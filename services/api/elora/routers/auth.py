import re
import uuid
from datetime import date, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import available_timezones

from fastapi import APIRouter, Request
from pydantic import AfterValidator, EmailStr, Field, TypeAdapter, field_validator
from sqlalchemy import or_, select, update

from .. import otp
from ..config import get_settings
from ..demo import visits
from ..deps import DB, Me, OwnAccount
from ..errors import ApiError, conflict, invalid, not_found
from ..infra import audit, enqueue, rate_limit
from ..models import AuthSession, Person, PrivacySettings, User, UserProfile
from ..security import access_token, digest, hash_password, is_minor, new_token, now, verify_password
from ..usernames import suggest
from ..views import Model, Ok, SpokenLanguage

router = APIRouter(prefix="/auth", tags=["auth"])
_email = TypeAdapter(EmailStr)


def normalise(value: str) -> str:
    value = value.strip()
    if "@" in value:
        return str(_email.validate_python(value)).lower()
    phone = re.sub(r"[\s\-()]", "", value)
    if re.fullmatch(r"[6-9]\d{9}", phone):
        phone = "+91" + phone
    if not re.fullmatch(r"\+[1-9]\d{7,14}", phone):
        raise ValueError("Enter an email address or a phone number with country code")
    return phone


Identifier = Annotated[str, AfterValidator(normalise)]
Password = Annotated[str, Field(min_length=10, max_length=128)]


class Register(Model):
    identifier: Identifier
    password: Password
    display_name: str = Field(min_length=1, max_length=80)
    birth_date: date
    preferred_language: Literal["en-IN", "ta-IN", "ml-IN", "hi-IN"] = "en-IN"
    communication_language: SpokenLanguage | None = Field(None, description="For April and chats. The app's if left out")
    time_zone: str = Field("Asia/Kolkata", max_length=60)

    @field_validator("time_zone")
    @classmethod
    def _tz(cls, v):
        return v if v in available_timezones() else "Asia/Kolkata"  # it can be changed later; an unknown one breaks April


class CodeSent(Model):
    identifier: str
    dev_code: str | None = Field(None, description="Only present with OTP_PROVIDER=console in development")


class Login(Model):
    identifier: Identifier
    password: str = Field(max_length=128)


class CodeRequest(Model):
    identifier: Identifier
    purpose: Literal["VERIFY", "LOGIN", "RECOVER"]


class CodeCheck(Model):
    identifier: Identifier
    code: str = Field(pattern=r"^\d{6}$")


class Recover(CodeCheck):
    new_password: Password


class PasswordChange(Model):
    current_password: str = Field(max_length=128)
    new_password: Password


class Tokens(Model):
    access_token: str
    refresh_token: str
    expires_in: int
    user_id: uuid.UUID


class RefreshIn(Model):
    refresh_token: str = Field(max_length=100)


class SessionView(Model):
    id: uuid.UUID
    user_agent: str
    created_at: datetime
    last_used_at: datetime
    current: bool


async def _guard(request: Request, identifier: str, action: str, per_id: int = 8) -> None:
    ip = request.client.host if request.client else "unknown"
    await rate_limit(f"{action}:ip:{ip}", 60, 900)
    await rate_limit(f"{action}:id:{digest(identifier)}", per_id, 900)


async def _find(db: DB, identifier: str) -> User | None:
    return await db.scalar(select(User).where(or_(User.email == identifier, User.phone == identifier),
                                              User.status == "ACTIVE"))


async def _start_session(db: DB, user: User, request: Request, until: datetime | None = None) -> Tokens:
    refresh = new_token()
    st = get_settings()
    sess = AuthSession(id=uuid.uuid4(), user_id=user.id, refresh_hash=digest(refresh),
                       user_agent=request.headers.get("user-agent", "")[:200],
                       expires_at=until or now() + timedelta(days=st.refresh_token_days))
    db.add(sess)
    audit(db, user.id, "auth.sign_in")
    await db.commit()
    return Tokens(access_token=access_token(user.id, sess.id), refresh_token=refresh,
                  expires_in=st.access_token_minutes * 60, user_id=user.id)


def _verified(user: User, identifier: str) -> bool:
    return bool(user.email_verified_at if "@" in identifier else user.phone_verified_at)


async def _free_username(db: DB, display_name: str) -> str:
    pick = suggest(display_name)
    while await db.scalar(select(UserProfile.user_id).where(UserProfile.username == pick)):
        pick = suggest(display_name)
    return pick


@router.post("/register", response_model=CodeSent, status_code=201)
async def register(body: Register, request: Request, db: DB):
    await _guard(request, body.identifier, "register")
    if body.birth_date > date.today():
        raise invalid("Date of birth can't be in the future")
    if (date.today() - body.birth_date).days < 13 * 365.25:
        raise invalid("You need to be at least 13 to have your own Elora account. A relative can add you to the tree.",
                      "too_young")
    existing = await _find(db, body.identifier)
    if existing and _verified(existing, body.identifier):
        raise conflict("An account already uses that email or phone. Sign in instead.", "account_exists")
    if existing:  # never verified: the real owner may restart sign-up
        await db.delete(existing)
        await db.flush()
    is_email = "@" in body.identifier
    user = User(id=uuid.uuid4(), email=body.identifier if is_email else None,
                phone=None if is_email else body.identifier, password_hash=hash_password(body.password),
                birth_date=body.birth_date)
    db.add(user)
    await db.flush()
    db.add_all([
        UserProfile(user_id=user.id, display_name=body.display_name.strip(), username=await _free_username(db, body.display_name),
                    preferred_language=body.preferred_language,
                    communication_language=body.communication_language or body.preferred_language, time_zone=body.time_zone),
        PrivacySettings(user_id=user.id, findable=not is_minor(body.birth_date)),
        Person(user_id=user.id, display_name=body.display_name.strip(), birth_date=body.birth_date,
               created_by=user.id),
    ])
    await db.commit()
    return CodeSent(identifier=body.identifier, dev_code=await otp.send(db, body.identifier, "VERIFY"))


@router.post("/code", response_model=CodeSent)
async def request_code(body: CodeRequest, request: Request, db: DB):
    """Always answers the same way, so it can't be used to test who has an account."""
    await _guard(request, body.identifier, "code", per_id=5)
    known = await _find(db, body.identifier) is not None
    return CodeSent(identifier=body.identifier, dev_code=await otp.send(db, body.identifier, body.purpose, known))


async def _code_user(db: DB, body: CodeCheck, purpose: str) -> User:
    await otp.verify(db, body.identifier, purpose, body.code)
    user = await _find(db, body.identifier)
    if not user:
        raise invalid("That code isn't right or has expired. Request a new one.", "invalid_code")
    if "@" in body.identifier:
        user.email_verified_at = user.email_verified_at or now()
    else:
        user.phone_verified_at = user.phone_verified_at or now()
    return user


@router.post("/verify", response_model=Tokens)
async def verify(body: CodeCheck, request: Request, db: DB):
    await _guard(request, body.identifier, "verify", per_id=20)
    return await _start_session(db, await _code_user(db, body, "VERIFY"), request)


@router.post("/login/code", response_model=Tokens)
async def login_code(body: CodeCheck, request: Request, db: DB):
    await _guard(request, body.identifier, "verify", per_id=20)
    return await _start_session(db, await _code_user(db, body, "LOGIN"), request)


@router.post("/login", response_model=Tokens)
async def login(body: Login, request: Request, db: DB):
    await _guard(request, body.identifier, "login", per_id=10)
    user = await _find(db, body.identifier)
    if not verify_password(body.password, user.password_hash if user else None):
        raise ApiError(401, "invalid_credentials", "That email or phone and password don't match")
    if not _verified(user, body.identifier):
        raise ApiError(403, "not_verified", "Confirm your email or phone to finish signing up")
    return await _start_session(db, user, request)


@router.post("/recover", response_model=Tokens)
async def recover(body: Recover, request: Request, db: DB):
    await _guard(request, body.identifier, "verify", per_id=20)
    user = await _code_user(db, body, "RECOVER")
    user.password_hash = hash_password(body.new_password)
    await db.execute(update(AuthSession).where(AuthSession.user_id == user.id).values(revoked_at=now()))
    audit(db, user.id, "auth.password_reset")
    return await _start_session(db, user, request)


class DemoOffer(Model):
    available: bool = Field(description="This server lets people try an invented family without an account")


@router.get("/demo", response_model=DemoOffer)
async def demo_offer():
    return DemoOffer(available=get_settings().demo_visits_per_day > 0)


@router.post("/demo", response_model=Tokens, status_code=201)
async def try_demo(request: Request, db: DB):
    """Makes a private copy of the invented family and signs the visitor in as Ananya. It is deleted a day later, or when
    they leave. Copies can't reach each other or any real account."""
    ip = request.client.host if request.client else "unknown"
    user, until = await visits.start(db, ip)
    return await _start_session(db, user, request, until)


@router.post("/refresh", response_model=Tokens)
async def refresh(body: RefreshIn, db: DB):
    """Rotates on every use. Replaying a rotated token ends the session, since it may have been stolen."""
    h = digest(body.refresh_token)
    sess = await db.scalar(select(AuthSession).where(
        or_(AuthSession.refresh_hash == h, AuthSession.previous_hash == h)).with_for_update())
    expired = ApiError(401, "session_ended", "Please sign in again")
    if not sess or sess.revoked_at or sess.expires_at < now():
        raise expired
    if sess.previous_hash == h:
        # Two tabs may refresh together; outside that short window treat it as theft.
        if now() - sess.last_used_at > timedelta(seconds=20):
            sess.revoked_at = now()
            audit(db, sess.user_id, "auth.refresh_reuse", "session", sess.id)
            await db.commit()
            raise expired
        raise ApiError(409, "refresh_raced", "Another tab just refreshed this session")
    token = new_token()
    sess.previous_hash, sess.refresh_hash, sess.last_used_at = sess.refresh_hash, digest(token), now()
    await db.commit()
    return Tokens(access_token=access_token(sess.user_id, sess.id), refresh_token=token,
                  expires_in=get_settings().access_token_minutes * 60, user_id=sess.user_id)


@router.post("/password", response_model=Ok)
async def change_password(body: PasswordChange, request: Request, me: OwnAccount, db: DB):
    """Signs out every other device, in case the old password was known to someone."""
    await _guard(request, str(me.id), "password")
    user = await db.get(User, me.id)
    if not verify_password(body.current_password, user.password_hash):
        raise ApiError(403, "wrong_password", "That isn't your current password")
    user.password_hash = hash_password(body.new_password)
    await db.execute(update(AuthSession).where(AuthSession.user_id == me.id, AuthSession.id != me.session_id,
                                               AuthSession.revoked_at.is_(None)).values(revoked_at=now()))
    audit(db, me.id, "auth.password_changed")
    await db.commit()
    return Ok()


@router.post("/logout", response_model=Ok)
async def logout(me: Me, db: DB):
    if me.demo:  # nobody can come back to this copy
        await enqueue(db, "demo.delete", {"demo_id": me.demo}, dedupe=f"demo.delete:{me.demo}")
    await db.execute(update(AuthSession).where(AuthSession.id == me.session_id).values(revoked_at=now()))
    await db.commit()
    return Ok()


@router.get("/sessions", response_model=list[SessionView])
async def sessions(me: Me, db: DB):
    rows = await db.scalars(select(AuthSession).where(
        AuthSession.user_id == me.id, AuthSession.revoked_at.is_(None), AuthSession.expires_at > now())
        .order_by(AuthSession.last_used_at.desc()))
    return [SessionView(id=r.id, user_agent=r.user_agent, created_at=r.created_at, last_used_at=r.last_used_at,
                        current=r.id == me.session_id) for r in rows]


@router.delete("/sessions/{session_id}", response_model=Ok)
async def end_session(session_id: uuid.UUID, me: Me, db: DB):
    res = await db.execute(update(AuthSession).where(
        AuthSession.id == session_id, AuthSession.user_id == me.id).values(revoked_at=now()))
    if not res.rowcount:
        raise not_found("Session")
    await db.commit()
    return Ok()

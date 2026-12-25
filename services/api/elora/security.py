import base64
import hashlib
import hmac
import secrets
import uuid
from datetime import UTC, date, datetime, timedelta

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from cryptography.fernet import Fernet, InvalidToken

from .config import get_settings
from .errors import ApiError

_hasher = PasswordHasher()  # Argon2id
_DUMMY = _hasher.hash("timing-equaliser")


def now() -> datetime:
    return datetime.now(UTC)


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password: str, stored: str | None) -> bool:
    """Runs a hash even for unknown accounts so timing does not reveal who has one."""
    try:
        return _hasher.verify(stored or _DUMMY, password) and stored is not None
    except (VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def digest(value: str) -> str:
    """Keyed digest for lookup of random tokens and OTP codes."""
    return hmac.new(get_settings().jwt_secret.encode(), value.encode(), hashlib.sha256).hexdigest()


def access_token(user_id: uuid.UUID, session_id: uuid.UUID) -> str:
    st = get_settings()
    issued = now()
    return jwt.encode(
        {"sub": str(user_id), "sid": str(session_id), "iat": issued, "typ": "access",
         "exp": issued + timedelta(minutes=st.access_token_minutes)},
        st.jwt_secret, algorithm="HS256",
    )


def read_access_token(token: str) -> tuple[uuid.UUID, uuid.UUID]:
    try:
        claims = jwt.decode(token, get_settings().jwt_secret, algorithms=["HS256"], options={"require": ["exp", "sub"]})
        if claims.get("typ") != "access":
            raise jwt.InvalidTokenError
        return uuid.UUID(claims["sub"]), uuid.UUID(claims["sid"])
    except (jwt.InvalidTokenError, KeyError, ValueError) as exc:
        raise ApiError(401, "invalid_token", "Please sign in again") from exc


def _fernet() -> Fernet:
    key = hashlib.sha256(b"elora-data:" + get_settings().data_encryption_secret.encode()).digest()
    return Fernet(base64.urlsafe_b64encode(key))


def encrypt(data: bytes) -> bytes:
    return _fernet().encrypt(data)


def decrypt(data: bytes) -> bytes:
    try:
        return _fernet().decrypt(data)
    except InvalidToken as exc:
        raise ApiError(500, "decryption_failed", "Protected data could not be read") from exc


def is_minor(birth: date | None) -> bool:
    """Unknown age is treated as a minor for voice cloning and behavioural simulation."""
    if birth is None:
        return True
    t = date.today()
    return t.year - birth.year - ((t.month, t.day) < (birth.month, birth.day)) < 18

import uuid
from datetime import datetime, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import Field
from sqlalchemy import select

from ..authz import shares_family
from ..consent import STYLE, active, revoke, style_grants
from ..deps import DB, Me
from ..errors import conflict, forbidden, not_found
from ..infra import audit
from ..models import ConsentRecord, User
from ..security import now
from ..views import Model, Ok, UserCard, user_cards
from .users import is_minor

router = APIRouter(prefix="/consents", tags=["consents"])


class ConsentView(Model):
    id: uuid.UUID
    scope: str
    context_type: str
    context_id: uuid.UUID | None
    recipients: list[UserCard]
    purposes: list[str]
    status: str
    issued_at: datetime
    expires_at: datetime | None
    revoked_at: datetime | None


class GrantIn(Model):
    """Only scopes that involve no voice synthesis. Cloning needs the spoken protocol under /voice-profiles."""

    scope: Literal["VOICE_ARCHIVE", "BEHAVIORAL_SIMULATION"]
    recipient_ids: list[uuid.UUID] = Field(default=[], max_length=20)
    days: int = Field(180, ge=1, le=365)
    i_understand: Literal[True]


@router.get("", response_model=list[ConsentView])
async def list_consents(me: Me, db: DB):
    rows = list(await db.scalars(select(ConsentRecord).where(
        ConsentRecord.subject_id == me.id, ConsentRecord.status != "PENDING",
        (ConsentRecord.scope != "CHAT_TRANSLATION") | (ConsentRecord.status != "REJECTED")).order_by(ConsentRecord.issued_at.desc())))
    cards = await user_cards(db, {r for c in rows for r in c.recipient_ids})
    return [ConsentView(id=c.id, scope=c.scope, context_type=c.context_type, context_id=c.context_id,
                        purposes=c.purposes, status=c.status, issued_at=c.issued_at, expires_at=c.expires_at,
                        revoked_at=c.revoked_at, recipients=[cards[r] for r in c.recipient_ids if r in cards])
            for c in rows]


@router.post("", response_model=Ok, status_code=201)
async def grant(body: GrantIn, me: Me, db: DB):
    if body.scope == "BEHAVIORAL_SIMULATION":
        if is_minor((await db.get(User, me.id)).birth_date):
            raise forbidden("Personalised rehearsal isn't available for people under 18")
        if not body.recipient_ids:
            raise conflict("Choose who may practise with your communication style", "recipients_required")
    for r in body.recipient_ids:
        if r == me.id or not await shares_family(db, me.id, r):
            raise not_found("Relative")
    existing = await active(db, me.id, body.scope)
    for old in await style_grants(db, me.id) if body.scope == STYLE else [existing] if existing else []:
        await revoke(db, old, me.id)  # a new choice replaces the old one
    db.add(ConsentRecord(subject_id=me.id, scope=body.scope, recipient_ids=body.recipient_ids, purposes=[body.scope],
                         context_type="VOICE_PROFILE" if body.scope == "VOICE_ARCHIVE" else "GENERAL",
                         expires_at=now() + timedelta(days=body.days)))
    audit(db, me.id, "consent.grant", "consent", scope=body.scope)
    await db.commit()
    return Ok()


@router.post("/{consent_id}/revoke", response_model=Ok)
async def revoke_consent(consent_id: uuid.UUID, me: Me, db: DB):
    c = await db.get(ConsentRecord, consent_id)
    if not c or c.subject_id != me.id:
        raise not_found("Consent")
    await revoke(db, c, me.id)
    await db.commit()
    return Ok()

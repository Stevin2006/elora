import uuid
from dataclasses import dataclass
from typing import Annotated

from fastapi import Depends, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_db
from .errors import ApiError
from .infra import rate_limit
from .models import AuthSession, User
from .security import now, read_access_token

DB = Annotated[AsyncSession, Depends(get_db)]
_bearer = HTTPBearer(auto_error=False)


@dataclass(frozen=True)
class Viewer:
    id: uuid.UUID
    session_id: uuid.UUID


async def authenticate(db: AsyncSession, token: str) -> Viewer:
    user_id, session_id = read_access_token(token)
    # Checked on every request so signing out or deleting an account takes effect immediately.
    ok = await db.scalar(
        select(AuthSession.id).join(User, User.id == AuthSession.user_id).where(
            AuthSession.id == session_id, AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None),
            AuthSession.expires_at > now(), User.status == "ACTIVE")
    )
    if not ok:
        raise ApiError(401, "session_ended", "Please sign in again")
    return Viewer(user_id, session_id)


async def current_viewer(
    request: Request, db: DB, cred: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]
) -> Viewer:
    if cred is None:
        raise ApiError(401, "not_authenticated", "Please sign in")
    viewer = await authenticate(db, cred.credentials)
    await rate_limit(f"api:{viewer.id}", 600, 60)
    request.state.user_id = viewer.id
    return viewer


Me = Annotated[Viewer, Depends(current_viewer)]

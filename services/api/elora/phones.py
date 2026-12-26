"""Notifications for phones whose app is closed, sent straight to Google (Firebase Cloud Messaging, HTTP v1).

Off until FIREBASE_SERVICE_ACCOUNT is set; scripts/set-up-push.sh does that. Google receives a title such as a name, and
never the words of a message. A phone stops getting them as soon as its sign-in ends.
"""
import asyncio
import base64
import json
import logging
import time
import uuid

import httpx
import jwt
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from .config import get_settings
from .models import AuthSession, UserDevice
from .security import now

log = logging.getLogger("elora.phones")
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
_token: tuple[str, str, float] = ("", "", 0.0)  # whose, the token, until when


def account() -> dict | None:
    raw = get_settings().firebase_service_account
    return json.loads(base64.b64decode(raw)) if raw else None


async def _bearer(http: httpx.AsyncClient, acc: dict) -> str:
    global _token
    if _token[0] == acc["client_email"] and _token[2] > time.time() + 60:
        return _token[1]
    at = int(time.time())
    claim = jwt.encode({"iss": acc["client_email"], "scope": SCOPE, "aud": acc["token_uri"], "iat": at, "exp": at + 3600},
                       acc["private_key"], algorithm="RS256")
    r = await http.post(acc["token_uri"], data={"grant_type": "urn:ietf:params:oauth:grant-type:jwt-bearer",
                                                "assertion": claim})
    r.raise_for_status()
    got = r.json()
    _token = (acc["client_email"], got["access_token"], at + int(got.get("expires_in", 3600)))
    return _token[1]


async def push(db: AsyncSession, users: list[uuid.UUID], title: str, body: str, link: str, *, kind: str = "notice",
               tag: str = "", seconds: int = 86_400) -> None:
    """`kind` picks the sound and how urgent it is: call, message or notice. A later one with the same tag replaces it."""
    acc = account()
    if not acc or not users:
        return
    tokens = list(await db.scalars(select(UserDevice.push_token).join(AuthSession, AuthSession.id == UserDevice.session_id)
                                   .where(UserDevice.user_id.in_(users), AuthSession.revoked_at.is_(None),
                                          AuthSession.expires_at > now())))
    if not tokens:
        return
    shown = {"channel_id": {"call": "calls", "message": "messages"}.get(kind, "default")} | ({"tag": tag} if tag else {})
    message = {"notification": {"title": title, "body": body}, "data": {"link": link, "kind": kind},
               "android": {"priority": "NORMAL" if kind == "notice" else "HIGH", "ttl": f"{seconds}s", "notification": shown}}
    url = f"{get_settings().firebase_url}/v1/projects/{acc['project_id']}/messages:send"
    async with httpx.AsyncClient(timeout=10) as http:
        head = {"Authorization": f"Bearer {await _bearer(http, acc)}"}
        answers = await asyncio.gather(*(http.post(url, headers=head, json={"message": {**message, "token": t}})
                                         for t in tokens), return_exceptions=True)
    failed = 0
    for token, r in zip(tokens, answers, strict=True):
        if isinstance(r, httpx.Response) and r.is_success:
            continue
        # The app was removed, or belongs to another Firebase project: this address will never work again.
        if isinstance(r, httpx.Response) and any(x in r.text for x in ("UNREGISTERED", "SENDER_ID_MISMATCH")):
            await db.execute(delete(UserDevice).where(UserDevice.push_token == token))
            continue
        failed += 1
        log.warning("push failed", extra={"fields": {"status": getattr(r, "status_code", type(r).__name__), "kind": kind}})
    await db.commit()
    if failed == len(tokens):
        raise RuntimeError("no phone could be reached")  # the job tries again

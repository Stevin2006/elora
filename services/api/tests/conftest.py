"""Tests run against real PostgreSQL, Redis and object storage; each xdist worker gets its own database."""
import asyncio
import os
import socket
import uuid
from datetime import date, timedelta

_n = int(os.environ.get("PYTEST_XDIST_WORKER", "gw0")[2:])
_base = os.environ.get("TEST_DATABASE_URL", "postgresql+asyncpg://elora:elora_dev_password@localhost:5440/elora")
DB_NAME = f"elora_test_{_n}"

# Far from today, so no test depends on whose birthday is next week.
BIRTH = (date.today() + timedelta(days=120)).replace(day=1, year=1990)


def _ports() -> list[int]:
    """Two free ports from a range only this worker uses. Asking the OS for "any" port lets two workers collide."""
    found = []
    for port in range(21_000 + _n * 50, 21_050 + _n * 50):
        with socket.socket() as sock:
            try:
                sock.bind(("127.0.0.1", port))
            except OSError:
                continue
            found.append(port)
        if len(found) == 2:
            return found
    raise RuntimeError("no free test ports")


STUB_PORT, API_PORT = _ports()
os.environ.update(
    ELORA_ENV="test", DATABASE_URL=_base.rsplit("/", 1)[0] + "/" + DB_NAME, JWT_SECRET="t" * 40,
    DATA_ENCRYPTION_SECRET="d" * 40, REDIS_URL=os.environ.get("TEST_REDIS_URL", "redis://localhost:6390") + f"/{_n + 1}",
    NEO4J_URI="", S3_BUCKET=f"elora-test-{_n}", OTP_PROVIDER="console", SARVAM_API_KEY="stub-key",
    SARVAM_BASE_URL=f"http://127.0.0.1:{STUB_PORT}", SARVAM_LLM_MODEL="sarvam-105b", SARVAM_STT_MODEL="saaras:v4",
    SARVAM_VOICE_LLM_MODEL="sarvam-105b-conversations", VOICE_CLONING_PROVIDER="sarvam", VOICE_CLONING_API_KEY="",
    SPEAKER_VERIFICATION_PROVIDER="dev_mock", AI_DAILY_REQUEST_LIMIT="100000",
    S3_ENDPOINT=os.environ.get("TEST_S3_ENDPOINT", "http://localhost:9010"), S3_PUBLIC_ENDPOINT="",
    S3_ACCESS_KEY="elora", S3_SECRET_KEY="elora_dev_password")

import httpx  # noqa: E402
import pytest  # noqa: E402
import uvicorn  # noqa: E402
from sqlalchemy import text  # noqa: E402
from sqlalchemy.ext.asyncio import create_async_engine  # noqa: E402

from elora import db, jobs  # noqa: E402
from elora.infra import redis_client  # noqa: E402
from elora.main import app  # noqa: E402
from elora.models import Base  # noqa: E402

from . import sarvam_stub  # noqa: E402


async def _serve(application, port):
    server = uvicorn.Server(uvicorn.Config(application, host="127.0.0.1", port=port, log_level="error"))
    task = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.02)
    return server, task


@pytest.fixture(scope="session", autouse=True)
async def api_server():
    admin = create_async_engine(_base, isolation_level="AUTOCOMMIT")
    async with admin.connect() as c:
        await c.execute(text(f'DROP DATABASE IF EXISTS "{DB_NAME}" WITH (FORCE)'))
        await c.execute(text(f'CREATE DATABASE "{DB_NAME}"'))
    await admin.dispose()
    db.configure()
    async with db.engine().begin() as c:
        await c.execute(text("CREATE EXTENSION vector"))
        await c.execute(text("CREATE EXTENSION pg_trgm"))
        await c.run_sync(Base.metadata.create_all)
    await redis_client().flushdb()
    stub = await _serve(sarvam_stub.app, STUB_PORT)
    api = await _serve(app, API_PORT)
    yield f"http://127.0.0.1:{API_PORT}"
    for server, task in (api, stub):
        server.should_exit = True
        await task


@pytest.fixture(autouse=True)
async def _clean():
    sarvam_stub.state.reset()
    yield


@pytest.fixture
def stub():
    return sarvam_stub.state


class User:
    def __init__(self, http: httpx.AsyncClient, tokens: dict, name: str, email: str):
        self.http, self.name, self.email = http, name, email
        self.id, self.token, self.refresh = tokens["user_id"], tokens["access_token"], tokens["refresh_token"]
        self.person = None

    async def req(self, method, path, expect=None, **kw):
        r = await self.http.request(method, "/api/v1" + path, headers={"authorization": f"Bearer {self.token}"}, **kw)
        if expect is None:
            assert r.is_success, f"{method} {path} -> {r.status_code} {r.text[:400]}"
        else:
            assert r.status_code == expect, f"{method} {path} -> {r.status_code}, wanted {expect}: {r.text[:400]}"
        return r.json() if r.headers.get("content-type", "").startswith("application/json") else r.content

    async def get(self, path, expect=None, **params):
        return await self.req("GET", path, expect, params=params)

    async def post(self, path, body=None, expect=None, **params):
        return await self.req("POST", path, expect, json=body or {}, params=params)

    async def put(self, path, body=None, expect=None, **params):
        return await self.req("PUT", path, expect, json=body or {}, params=params)

    async def patch(self, path, body, expect=None):
        return await self.req("PATCH", path, expect, json=body)

    async def delete(self, path, expect=None):
        return await self.req("DELETE", path, expect)

    async def upload(self, data: bytes, ctype: str) -> str:
        up = await self.post("/media/uploads", {"content_type": ctype, "size_bytes": len(data)})
        async with httpx.AsyncClient() as c:
            r = await c.put(up["upload_url"], content=data, headers=up["headers"])
            assert r.is_success, r.text
        await self.post(f"/media/{up['media_id']}/complete")
        return up["media_id"]


PASSWORD = "correct horse battery"


@pytest.fixture(scope="session")
async def http(api_server):
    async with httpx.AsyncClient(base_url=api_server, timeout=30) as c:
        yield c


@pytest.fixture(scope="session")
def signup(http):
    async def make(name="Asha", birth=BIRTH, gender="FEMALE") -> User:
        email = f"{name.lower().split()[0]}-{uuid.uuid4().hex[:8]}@example.com"
        await redis_client().flushdb()  # every test user shares one IP; rate limits have their own test
        r = await http.post("/api/v1/auth/register", json={"identifier": email, "password": PASSWORD,
                                                           "display_name": name, "birth_date": str(birth)})
        assert r.status_code == 201, r.text
        r = await http.post("/api/v1/auth/verify", json={"identifier": email, "code": r.json()["dev_code"]})
        u = User(http, r.json(), name, email)
        u.person = (await u.patch("/users/me", {"gender": gender}))["person_id"]
        return u
    return make


async def join(host: User, guest: User, family_id: str, person_id: str | None = None) -> None:
    inv = await host.post(f"/families/{family_id}/invitations", {"person_id": person_id})
    await guest.post("/families/invitations/accept", {"token": inv["token"]})


@pytest.fixture
def family(signup):
    async def make(*names: str, **kw) -> tuple[dict, list[User]]:
        users = [await signup(n) for n in names]
        fam = await users[0].post("/families", {"name": f"{names[0]} family", **kw})
        for u in users[1:]:
            await join(users[0], u, fam["id"])
        return fam, users
    return make


async def drain(limit: int = 200) -> None:
    """Run every queued job. Delayed ones (except call timeouts) are pulled forward only once nothing else is due,
    so they still run after the work they were delayed for."""
    for _ in range(limit):
        ids = await jobs.claim_ready()
        for i in ids:
            outcome = await jobs.process(i)
            assert outcome in ("DONE", "SKIPPED"), await _error(i)
        if not ids and not await sql("update outbox_events set available_at = now() where status = 'PENDING' "
                                     "and topic <> 'call.timeout'"):
            return


async def _error(i):
    """The failed job plus the recent job history, since a surprise usually comes from an earlier job."""
    async with db.session() as s:
        bad = (await s.execute(text("select topic, payload, last_error from outbox_events where id=:i"), {"i": i})).one()
        past = (await s.execute(text("select topic, payload, status, attempts, created_at::time, available_at::time "
                                     "from outbox_events where topic like '%call%' order by created_at desc limit 8"))).all()
    return "\n".join(map(str, [bad, f"model calls: {len(sarvam_stub.state.chats)}", *past]))


async def sql(query: str, **params):
    async with db.session() as s:
        res = await s.execute(text(query), params)
        await s.commit()
        return res.all() if res.returns_rows else res.rowcount


async def dm(a: User, b: User) -> str:
    return (await a.post("/conversations/direct", {"user_id": b.id}))["id"]


async def say(u: User, conv: str, body: str, **kw) -> dict:
    return await u.post(f"/conversations/{conv}/messages", {"client_id": uuid.uuid4().hex, "body": body, **kw})

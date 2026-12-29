import asyncio
import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest
from sqlalchemy import text

from . import db, graph, storage
from .config import get_settings
from .demo.family import draw_all
from .errors import ApiError
from .infra import close_redis, redis_client
from .observability import HTTP_LATENCY, configure_logging, setup_tracing
from .routers import (
    april,
    auth,
    calls,
    consents,
    conversations,
    events,
    families,
    family_requests,
    friends,
    media,
    mediation,
    memories,
    notifications,
    posts,
    rehearsal_voice,
    relationships,
    search,
    simulations,
    stories,
    translation_voice,
    users,
    voice_profiles,
    ws,
)

log = logging.getLogger("elora.http")


@asynccontextmanager
async def lifespan(_: FastAPI):
    configure_logging()
    db.configure()
    await storage.ensure_bucket()
    await graph.ensure_schema()
    drawing = asyncio.create_task(asyncio.to_thread(draw_all)) if st.demo_visits_per_day else None  # so the first visitor doesn't wait
    yield
    if drawing:
        await drawing
    await graph.close()
    await close_redis()
    await db.engine().dispose()


st = get_settings()
app = FastAPI(title="Elora API", version="1.0.0", lifespan=lifespan,
              description="Private family network. April answers only from data the caller may already see.")
app.add_middleware(CORSMiddleware, allow_origins=[st.web_origin], allow_methods=["*"],
                   allow_headers=["authorization", "content-type", "x-request-id"], expose_headers=["x-request-id"])


@app.middleware("http")
async def request_context(request: Request, call_next):
    rid = uuid.uuid4().hex
    request.state.request_id = rid
    start = time.perf_counter()
    try:
        response = await call_next(request)
    except Exception as exc:  # answered here so that failures are counted and carry CORS headers
        response = await on_unhandled(request, exc)
    elapsed = time.perf_counter() - start
    route = getattr(request.scope.get("route"), "path", "unmatched")
    HTTP_LATENCY.labels(request.method, route, str(response.status_code)).observe(elapsed)
    log.info("request", extra={"fields": {"request_id": rid, "method": request.method, "route": route,
                                          "status": response.status_code, "ms": round(elapsed * 1000, 1)}})
    response.headers["x-request-id"] = rid
    response.headers["x-content-type-options"] = "nosniff"
    response.headers["cache-control"] = "no-store"
    return response


def _error(request: Request, status: int, code: str, message: str, details=None):
    return JSONResponse(status_code=status, content={"error": {
        "code": code, "message": message, "details": details or {},
        "request_id": getattr(request.state, "request_id", None)}})


@app.exception_handler(ApiError)
async def on_api_error(request: Request, exc: ApiError):
    return _error(request, exc.status, exc.code, exc.message, exc.details)


@app.exception_handler(RequestValidationError)
async def on_validation(request: Request, exc: RequestValidationError):
    fields = {".".join(str(p) for p in e["loc"][1:]) or "body": e["msg"] for e in exc.errors()}
    return _error(request, 422, "invalid_request", "Some details need another look", {"fields": fields})


@app.exception_handler(Exception)
async def on_unhandled(request: Request, exc: Exception):
    log.exception("unhandled", extra={"fields": {"error": type(exc).__name__}})
    return _error(request, 500, "internal_error", "Something went wrong on our side")


@app.get("/health", tags=["system"])
async def health():
    async with db.session() as s:
        await s.execute(text("select 1"))
    await redis_client().ping()
    return {"status": "ok", "graph": await graph.healthy(), "april": "sarvam" if st.ai_enabled else "extractive"}


@app.get("/metrics", include_in_schema=False)
async def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


for r in (auth, users, family_requests, families, relationships, posts, media, conversations, calls, consents, memories, stories,
          voice_profiles, rehearsal_voice, translation_voice, simulations, mediation, april, friends, events, notifications,
          search):
    app.include_router(r.router, prefix="/api/v1")
app.include_router(ws.router)
setup_tracing(app)

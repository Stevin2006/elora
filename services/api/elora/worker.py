"""Celery entry point. The outbox table is the source of truth; Celery supplies processes and scheduling."""
import asyncio
import os
import uuid

from celery import Celery
from celery.signals import worker_process_init, worker_ready

from . import db, graph, jobs
from .config import get_settings
from .infra import close_redis
from .observability import configure_logging

app = Celery("elora", broker=get_settings().redis_url)
app.conf.update(task_ignore_result=True, task_acks_late=True, worker_prefetch_multiplier=4, timezone="UTC",
                broker_connection_retry_on_startup=True, worker_hijack_root_logger=False, beat_schedule={
                    "outbox": {"task": "outbox.dispatch", "schedule": 1.0, "options": {"expires": 5}},
                    "minute": {"task": "schedule.minute", "schedule": 60.0, "options": {"expires": 50}},
                    "hourly": {"task": "schedule.hourly", "schedule": 3600.0, "options": {"expires": 3000}},
                })


@worker_process_init.connect
def _init(**_):
    configure_logging()
    db.configure(null_pool=True)


@worker_ready.connect
def _metrics(**_):
    """Jobs run in child processes, so their numbers are gathered from the shared directory and served here."""
    if os.environ.get("PROMETHEUS_MULTIPROC_DIR"):
        from prometheus_client import CollectorRegistry, multiprocess, start_http_server
        registry = CollectorRegistry()
        multiprocess.MultiProcessCollector(registry)
        start_http_server(9100, registry=registry)


def _run(coro):
    async def main():
        try:
            return await coro
        finally:
            await graph.close()
            await close_redis()
    return asyncio.run(main())


@app.task(name="outbox.dispatch")
def dispatch():
    for event_id in _run(jobs.claim_ready()):
        process.delay(str(event_id))


@app.task(name="outbox.process")
def process(event_id: str):
    _run(jobs.process(uuid.UUID(event_id)))


async def _with_db(fn):
    async with db.session() as s:
        await fn(s)


@app.task(name="schedule.minute")
def minute():
    _run(_with_db(jobs.every_minute))


@app.task(name="schedule.hourly")
def hourly():
    _run(_with_db(jobs.hourly))

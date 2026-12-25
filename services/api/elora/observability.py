import json
import logging
import sys

from prometheus_client import Counter, Gauge, Histogram

from .config import get_settings

HTTP_LATENCY = Histogram("elora_http_seconds", "API latency", ["method", "route", "status"])
WS_CONNECTIONS = Gauge("elora_ws_connections", "Open WebSocket connections")
MESSAGE_LATENCY = Histogram("elora_message_publish_seconds", "Receive to publish latency for messages")
RETRIEVAL_LATENCY = Histogram("elora_retrieval_seconds", "April retrieval latency")
GRAPH_LATENCY = Histogram("elora_kinship_seconds", "Relationship lookup latency", ["source"])
AI_CALLS = Counter("elora_ai_calls_total", "Provider calls", ["operation", "outcome"])
AI_LATENCY = Histogram("elora_ai_seconds", "Provider latency", ["operation"])
AI_TOKENS = Counter("elora_ai_tokens_total", "LLM tokens", ["kind"])
VOICE_STAGE = Histogram("elora_voice_stage_seconds", "Voice pipeline stage latency", ["stage"],
                        buckets=(.05, .1, .2, .3, .5, .75, 1, 1.5, 2, 3, 5, 10))
JOB_LATENCY = Histogram("elora_job_seconds", "Background job duration", ["topic", "outcome"])
CACHE = Counter("elora_cache_total", "Cache lookups", ["cache", "outcome"])
CALLS = Counter("elora_calls_total", "Calls by result", ["outcome"])


class JsonFormatter(logging.Formatter):
    """Structured logs. Callers pass ids and timings only; never message text, transcripts or audio."""

    def format(self, record: logging.LogRecord) -> str:
        out = {"level": record.levelname, "logger": record.name, "msg": record.getMessage(),
               **getattr(record, "fields", {})}
        if record.exc_info:
            out["trace"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str)


def configure_logging() -> None:
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(JsonFormatter())
    root = logging.getLogger()
    root.handlers = [handler]
    root.setLevel(logging.INFO)
    for noisy in ("httpx", "uvicorn.access", "neo4j", "botocore"):
        logging.getLogger(noisy).setLevel(logging.WARNING)


def setup_tracing(app) -> None:
    endpoint = get_settings().otlp_endpoint
    if not endpoint:
        return
    from opentelemetry import trace
    from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
    from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
    from opentelemetry.sdk.resources import Resource
    from opentelemetry.sdk.trace import TracerProvider
    from opentelemetry.sdk.trace.export import BatchSpanProcessor

    provider = TracerProvider(resource=Resource.create({"service.name": "elora-api"}))
    provider.add_span_processor(BatchSpanProcessor(OTLPSpanExporter(endpoint=endpoint)))
    trace.set_tracer_provider(provider)
    FastAPIInstrumentor.instrument_app(app)

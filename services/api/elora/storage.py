import asyncio
import logging
from functools import lru_cache

import boto3
from botocore.client import Config
from botocore.exceptions import BotoCoreError, ClientError

from .config import get_settings
from .errors import unavailable

log = logging.getLogger("elora.storage")


@lru_cache
def _client(public: bool = False):
    st = get_settings()
    return boto3.client(
        "s3", endpoint_url=(st.s3_public_endpoint or st.s3_endpoint) if public else st.s3_endpoint,
        aws_access_key_id=st.s3_access_key, aws_secret_access_key=st.s3_secret_key, region_name="us-east-1",
        config=Config(signature_version="s3v4", s3={"addressing_style": "path"}, connect_timeout=3,
                      retries={"max_attempts": 2}))


async def _run(method: str, **kw):
    try:
        return await asyncio.to_thread(getattr(_client(), method), Bucket=get_settings().s3_bucket, **kw)
    except (BotoCoreError, ClientError) as exc:
        log.warning("storage", extra={"fields": {"op": method, "error": type(exc).__name__}})
        raise unavailable("Media storage is unavailable right now", "storage_unavailable") from exc


async def ensure_bucket() -> None:
    for attempt in range(10):
        try:
            await asyncio.to_thread(_client().create_bucket, Bucket=get_settings().s3_bucket)
            return
        except ClientError as exc:
            if exc.response["Error"]["Code"] in ("BucketAlreadyOwnedByYou", "BucketAlreadyExists"):
                return
            raise
        except BotoCoreError:
            if attempt == 9:
                log.error("storage unreachable; media features will fail")
                return
            await asyncio.sleep(1)


def presign_put(key: str, content_type: str, size: int) -> str:
    return _client(True).generate_presigned_url(
        "put_object", ExpiresIn=900,
        Params={"Bucket": get_settings().s3_bucket, "Key": key, "ContentType": content_type, "ContentLength": size})


def presign_get(key: str | None) -> str | None:
    if not key:
        return None
    st = get_settings()
    return _client(True).generate_presigned_url(
        "get_object", ExpiresIn=st.media_url_seconds, Params={"Bucket": st.s3_bucket, "Key": key})


async def head(key: str) -> dict:
    return await _run("head_object", Key=key)


async def read(key: str, first: int | None = None) -> bytes:
    kw = {"Range": f"bytes=0-{first - 1}"} if first else {}
    obj = await _run("get_object", Key=key, **kw)
    return await asyncio.to_thread(obj["Body"].read)


async def write(key: str, data: bytes, content_type: str) -> None:
    await _run("put_object", Key=key, Body=data, ContentType=content_type)


async def delete(*keys: str | None) -> None:
    for key in keys:
        if key:
            await _run("delete_object", Key=key)

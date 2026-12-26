import uuid
from typing import Literal

from fastapi import APIRouter
from pydantic import Field

from .. import storage
from ..deps import DB, Me
from ..errors import invalid, not_found
from ..infra import enqueue, rate_limit
from ..models import MediaAsset
from ..views import MediaView, Model, media_view

router = APIRouter(prefix="/media", tags=["media"])
MB = 1024 * 1024
ALLOWED = {
    "image/jpeg": ("IMAGE", 15), "image/png": ("IMAGE", 15), "image/webp": ("IMAGE", 15),
    "video/mp4": ("VIDEO", 200), "video/webm": ("VIDEO", 200), "video/quicktime": ("VIDEO", 200),
    "audio/webm": ("AUDIO", 60), "audio/ogg": ("AUDIO", 60), "audio/mpeg": ("AUDIO", 60), "audio/mp4": ("AUDIO", 60),
    "audio/x-m4a": ("AUDIO", 60), "audio/wav": ("AUDIO", 60), "application/pdf": ("DOCUMENT", 25),
}


def sniff(b: bytes) -> str | None:
    """Family of the actual bytes, so a script can't be stored under an image content type."""
    if b.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if b.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if b[:4] == b"RIFF" and b[8:12] == b"WEBP":
        return "image/webp"
    if b[:4] == b"RIFF" and b[8:12] == b"WAVE":
        return "audio/wav"
    if b.startswith(b"%PDF-"):
        return "application/pdf"
    if b.startswith(b"\x1aE\xdf\xa3"):
        return "webm"
    if b[4:8] == b"ftyp":
        return "mp4"
    if b.startswith(b"OggS"):
        return "audio/ogg"
    if b.startswith(b"ID3") or (len(b) > 1 and b[0] == 0xFF and b[1] & 0xE0 == 0xE0):
        return "audio/mpeg"
    return None


def matches(declared: str, actual: str | None) -> bool:
    if actual == "webm":
        return declared in ("video/webm", "audio/webm")
    if actual == "mp4":
        return declared in ("video/mp4", "video/quicktime", "audio/mp4", "audio/x-m4a")
    return declared == actual


class UploadIn(Model):
    content_type: str = Field(max_length=80)
    size_bytes: int = Field(gt=0)
    file_name: str = Field("", max_length=200)
    description: str = Field("", max_length=500)


class UploadOut(Model):
    media_id: uuid.UUID
    upload_url: str
    method: Literal["PUT"] = "PUT"
    headers: dict[str, str]


@router.post("/uploads", response_model=UploadOut, status_code=201)
async def start_upload(body: UploadIn, me: Me, db: DB):
    await rate_limit(f"upload:{me.id}", 120, 3600)
    ctype = body.content_type.split(";")[0].strip().lower()
    if ctype not in ALLOWED:
        raise invalid("That kind of file can't be shared here. Try a photo, video, audio file or PDF.",
                      "unsupported_media")
    kind, limit = ALLOWED[ctype]
    if me.demo:  # anyone can open one without an account, so a copy can't be used to fill the disk
        await rate_limit(f"demo-upload:{me.id}", 20, 86_400)
        limit = min(limit, 15)
    if body.size_bytes > limit * MB:
        raise invalid(f"That file is too large. The limit is {limit} MB.", "too_large")
    m = MediaAsset(id=uuid.uuid4(), owner_id=me.id, object_key=f"media/{uuid.uuid4().hex}", kind=kind,
                   content_type=ctype, file_name=body.file_name, size_bytes=body.size_bytes,
                   description=body.description)
    db.add(m)
    await db.commit()
    return UploadOut(media_id=m.id, upload_url=storage.presign_put(m.object_key, ctype, body.size_bytes),
                     headers={"Content-Type": ctype})


@router.post("/{media_id}/complete", response_model=MediaView)
async def complete(media_id: uuid.UUID, me: Me, db: DB):
    m = await db.get(MediaAsset, media_id)
    if not m or m.owner_id != me.id:
        raise not_found("Upload")
    if m.status != "UPLOADING":
        return media_view(m)
    info = await storage.head(m.object_key)
    ok = info["ContentLength"] <= ALLOWED[m.content_type][1] * MB and \
        matches(m.content_type, sniff(await storage.read(m.object_key, 64)))
    if not ok:
        m.status = "REJECTED"
        await db.commit()
        await storage.delete(m.object_key)
        raise invalid("That file doesn't look like the type it claims to be", "unsupported_media")
    m.size_bytes = info["ContentLength"]
    # Audio and documents are usable at once; images and video wait for metadata stripping and thumbnails.
    m.status = "READY" if m.kind in ("AUDIO", "DOCUMENT") else "PROCESSING"
    await enqueue(db, "media.process", {"media_id": m.id})
    await db.commit()
    return media_view(m)


@router.get("/{media_id}", response_model=MediaView)
async def get_media(media_id: uuid.UUID, me: Me, db: DB):
    """Owner's view, for polling an upload. Others receive signed URLs inside posts, messages and stories."""
    m = await db.get(MediaAsset, media_id)
    if not m or m.owner_id != me.id:
        raise not_found("Upload")
    return media_view(m)

"""Загрузка медиафайлов администратором (афиши, фото, ролики для историй).

Файл приходит ТЕЛОМ запроса (Content-Type = тип файла), а не multipart: так не нужна новая зависимость, а размер можно
ограничить потоково, не читая файл целиком в память. Имя файла от клиента не используется вообще: сохраняем под
случайным идентификатором, расширение берём из РАСПОЗНАННОГО по содержимому типа (не из имени и не из заголовка).
Файлы лежат на диске в MEDIA_DIR (в базе — только адрес вида /media/<id>.<ext>), отдаются статикой с nosniff.
"""
import os
import re
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse

from .. import config
from ..auth import require_admin

router = APIRouter(prefix="/api/admin/media", dependencies=[Depends(require_admin)], tags=["admin-media"])

NAME_RE = re.compile(r"^[0-9a-f]{32}\.(jpg|png|webp|mp4|webm)$")
CHUNK = 64 * 1024


def sniff(head: bytes) -> tuple[str, str, str] | None:
    """(расширение, MIME, вид) по первым байтам файла; None — тип не поддерживается."""
    if head.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg", "image"
    if head.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png", "image"
    if head[:4] == b"RIFF" and head[8:12] == b"WEBP":
        return "webp", "image/webp", "image"
    if head[4:8] == b"ftyp":
        return "mp4", "video/mp4", "video"
    if head.startswith(b"\x1a\x45\xdf\xa3"):
        return "webm", "video/webm", "video"
    return None


def _limit(kind: str) -> int:
    return config.MAX_VIDEO_BYTES if kind == "video" else config.MAX_IMAGE_BYTES


@router.post("", status_code=201)
async def upload_media(request: Request):
    declared = request.headers.get("content-length")
    if declared and declared.isdigit() and int(declared) > max(config.MAX_VIDEO_BYTES, config.MAX_IMAGE_BYTES):
        raise HTTPException(413, "Файл слишком большой")

    os.makedirs(config.MEDIA_DIR, exist_ok=True)
    tmp_path = os.path.join(config.MEDIA_DIR, f".upload-{uuid.uuid4().hex}.part")
    total = 0
    head = b""
    info = None
    try:
        with open(tmp_path, "wb") as out:
            async for chunk in request.stream():
                if not chunk:
                    continue
                if info is None:
                    head += chunk
                    if len(head) < 16:
                        out.write(chunk)
                        total += len(chunk)
                        continue
                    info = sniff(head)
                    if info is None:
                        raise HTTPException(415, "Поддерживаются JPEG, PNG, WebP, MP4 и WebM")
                total += len(chunk)
                if total > _limit(info[2]):
                    mb = _limit(info[2]) // (1024 * 1024)
                    raise HTTPException(413, f"Файл слишком большой: максимум {mb} МБ")
                out.write(chunk)
        if info is None:  # файл короче 16 байт
            info = sniff(head)
        if info is None or total == 0:
            raise HTTPException(415, "Поддерживаются JPEG, PNG, WebP, MP4 и WebM")
        if total > _limit(info[2]):
            raise HTTPException(413, "Файл слишком большой")
        ext, mime, kind = info
        name = f"{uuid.uuid4().hex}.{ext}"
        os.replace(tmp_path, os.path.join(config.MEDIA_DIR, name))
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
    return {"url": f"/media/{name}", "name": name, "kind": kind, "content_type": mime, "size": total}


@router.delete("/{name}")
def delete_media(name: str):
    """Удаляет файл по имени, выданному при загрузке (имя проверяется по строгому шаблону — никаких путей)."""
    if not NAME_RE.fullmatch(name):
        raise HTTPException(404, "Файл не найден")
    path = os.path.join(config.MEDIA_DIR, name)
    if not os.path.isfile(path):
        raise HTTPException(404, "Файл не найден")
    os.remove(path)
    return {"ok": True}


# Публичная раздача: зрителям афиши и ролики нужны без авторизации. Имя проверяется по строгому шаблону (никаких путей),
# каталог читается из настроек на каждый запрос.
public_router = APIRouter(tags=["media"])


@public_router.get("/media/{name}", include_in_schema=False)
def get_media(name: str):
    if not NAME_RE.fullmatch(name):
        raise HTTPException(404, "Файл не найден")
    path = os.path.join(config.MEDIA_DIR, name)
    if not os.path.isfile(path):
        raise HTTPException(404, "Файл не найден")
    ext = name.rsplit(".", 1)[1]
    mime = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp", "mp4": "video/mp4", "webm": "video/webm"}[ext]
    return FileResponse(
        path,
        media_type=mime,
        headers={
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy": "default-src 'none'; sandbox",
            # имена случайные и неизменяемые → кэшируем надолго
            "Cache-Control": "public, max-age=31536000, immutable",
        },
    )

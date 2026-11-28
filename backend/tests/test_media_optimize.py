import shutil
import subprocess

import pytest

from app import config
from app.routers import media as media_router


@pytest.fixture(autouse=True)
def media_dir(tmp_path, monkeypatch):
    monkeypatch.setattr(config, "MEDIA_DIR", str(tmp_path / "media"))


def _upload(client, h, data):
    return client.post("/api/admin/media", content=data, headers=h).json()["url"]


def test_optimize_without_ffmpeg_keeps_original(client, admin_headers, monkeypatch):
    url = _upload(client, admin_headers, b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64)
    monkeypatch.setattr(media_router.shutil, "which", lambda _: None)
    r = client.post("/api/admin/media/optimize", json={"url": url}, headers=admin_headers).json()
    assert r == {"url": url, "optimized": False, "reason": "ffmpeg_unavailable"}
    assert client.get(url).status_code == 200


def test_optimize_garbage_video_fails_gracefully(client, admin_headers):
    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg отсутствует")
    url = _upload(client, admin_headers, b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64)  # похоже на mp4, но не видео
    r = client.post("/api/admin/media/optimize", json={"url": url}, headers=admin_headers).json()
    assert r["optimized"] is False and r["url"] == url and client.get(url).status_code == 200


def test_optimize_validation_and_admin_only(client, admin_headers):
    assert client.post("/api/admin/media/optimize", json={"url": "https://x/a.mp4"}, headers=admin_headers).status_code == 422
    assert client.post("/api/admin/media/optimize", json={"url": "/media/" + "a" * 32 + ".jpg"}, headers=admin_headers).status_code == 422
    assert client.post("/api/admin/media/optimize", json={"url": "/media/" + "a" * 32 + ".mp4"}, headers=admin_headers).status_code == 404
    assert client.post("/api/admin/media/optimize", json={"url": "/media/" + "a" * 32 + ".mp4"}).status_code == 401


def test_optimize_real_video_becomes_h264_faststart_mp4(client, admin_headers, tmp_path):
    if not shutil.which("ffmpeg"):
        pytest.skip("ffmpeg отсутствует")
    src = tmp_path / "in.webm"
    subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=30:duration=2", "-c:v", "libvpx", "-b:v", "3M", str(src)], check=True)
    url = _upload(client, admin_headers, src.read_bytes())
    assert url.endswith(".webm")
    r = client.post("/api/admin/media/optimize", json={"url": url}, headers=admin_headers).json()
    assert r["optimized"] is True and r["url"].endswith(".mp4") and r["url"] != url
    assert client.get(url).status_code == 404  # исходник удалён
    out = tmp_path / "out.mp4"
    out.write_bytes(client.get(r["url"]).content)
    probe = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_name,width,height,pix_fmt:stream=codec_type", "-of", "default=nw=1", str(out)], capture_output=True, text=True).stdout
    assert "codec_name=h264" in probe and "pix_fmt=yuv420p" in probe and "width=720" in probe and "codec_type=audio" not in probe
    head = out.read_bytes()[:4096]
    assert head.find(b"moov") != -1 and (head.find(b"moov") < out.read_bytes().find(b"mdat"))  # faststart: moov перед данными

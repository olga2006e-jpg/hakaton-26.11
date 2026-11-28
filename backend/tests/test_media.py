import os

import pytest

from app import config
from tests.conftest import USER_ID, make_init_data

JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
WEBP = b"RIFF\x24\x00\x00\x00WEBPVP8 " + b"\x00" * 32
MP4 = b"\x00\x00\x00\x18ftypisom" + b"\x00" * 64
WEBM = b"\x1a\x45\xdf\xa3" + b"\x00" * 64


@pytest.fixture(autouse=True)
def media_dir(tmp_path, monkeypatch):
    d = tmp_path / "media"
    monkeypatch.setattr(config, "MEDIA_DIR", str(d))
    monkeypatch.setattr(config, "MAX_IMAGE_BYTES", 2048)
    monkeypatch.setattr(config, "MAX_VIDEO_BYTES", 8192)
    return d


def up(client, body, headers, **kw):
    return client.post("/api/admin/media", content=body, headers={**headers, **kw.pop("extra", {})}, **kw)


@pytest.mark.parametrize("body,ext,kind", [(JPEG, "jpg", "image"), (PNG, "png", "image"), (WEBP, "webp", "image"), (MP4, "mp4", "video"), (WEBM, "webm", "video")])
def test_upload_ok_and_served(client, admin_headers, media_dir, body, ext, kind):
    r = up(client, body, admin_headers)
    assert r.status_code == 201, r.text
    j = r.json()
    assert j["kind"] == kind and j["url"].startswith("/media/") and j["url"].endswith("." + ext) and j["size"] == len(body)
    assert len(os.listdir(media_dir)) == 1  # временных файлов не осталось
    got = client.get(j["url"])
    assert got.status_code == 200 and got.content == body
    assert got.headers["x-content-type-options"] == "nosniff"
    assert "sandbox" in got.headers["content-security-policy"]


def test_upload_requires_admin(client, admin_headers, media_dir):
    assert up(client, JPEG, {}).status_code == 401
    assert up(client, JPEG, {"X-Telegram-Init-Data": make_init_data(USER_ID)}).status_code == 403
    assert up(client, JPEG, {"X-Telegram-Init-Data": "hash=bad"}).status_code == 401
    # даже в DEV_MODE неподписанный dev-заголовок не даёт прав, если он не из ADMIN_IDS
    assert up(client, JPEG, {"X-Dev-Telegram-Id": "5"}).status_code in (401, 403)
    assert not os.path.exists(media_dir) or os.listdir(media_dir) == []


def test_type_is_detected_by_content_not_name_or_header(client, admin_headers, media_dir):
    r = up(client, b"<html><script>alert(1)</script></html>", admin_headers, extra={"Content-Type": "image/jpeg", "X-File-Name": "evil.jpg"})
    assert r.status_code == 415
    r = up(client, b"MZ" + b"\x00" * 64, admin_headers, extra={"Content-Type": "video/mp4"})
    assert r.status_code == 415
    assert up(client, b"", admin_headers).status_code == 415
    assert os.listdir(media_dir) == []


def test_client_filename_is_ignored(client, admin_headers):
    r = up(client, JPEG, admin_headers, extra={"X-File-Name": "../../etc/passwd.jpg", "Content-Disposition": 'attachment; filename="../x.php"'})
    assert r.status_code == 201
    name = r.json()["name"]
    assert "/" not in name and ".." not in name and len(name) == 36


def test_size_limits(client, admin_headers, media_dir):
    assert up(client, JPEG + b"\x00" * 3000, admin_headers).status_code == 413  # картинка > 2048
    assert up(client, MP4 + b"\x00" * 3000, admin_headers).status_code == 201  # видео до 8192
    assert up(client, MP4 + b"\x00" * 9000, admin_headers).status_code == 413
    assert len([f for f in os.listdir(media_dir) if f.startswith(".upload")]) == 0


def test_delete(client, admin_headers, media_dir):
    name = up(client, PNG, admin_headers).json()["name"]
    assert client.delete(f"/api/admin/media/{name}", headers={"X-Telegram-Init-Data": make_init_data(USER_ID)}).status_code == 403
    assert client.delete("/api/admin/media/..%2F..%2Fapp%2Fmain.py", headers=admin_headers).status_code == 404
    assert client.delete("/api/admin/media/notahex.png", headers=admin_headers).status_code == 404
    assert client.delete(f"/api/admin/media/{name}", headers=admin_headers).status_code == 200
    assert client.get(f"/media/{name}").status_code == 404


def test_trailer_url_validation_and_persistence(client, admin_headers):
    name = up(client, MP4, admin_headers).json()["name"]
    body = {"title": "Тест", "trailer_url": f"/media/{name}"}
    r = client.post("/api/admin/shows", json=body, headers=admin_headers)
    assert r.status_code == 200 and r.json()["trailer_url"] == f"/media/{name}"
    sid = r.json()["id"]
    assert client.get(f"/api/shows/{sid}").json()["trailer_url"] == f"/media/{name}"
    for bad in ["javascript:alert(1)", "http://example.org/a.mp4", "/media/../../x.mp4", "https://example.org/page", "/media/abc.mp4", "data:video/mp4;base64,AAAA"]:
        assert client.post("/api/admin/shows", json={"title": "Тест", "trailer_url": bad}, headers=admin_headers).status_code == 422, bad
    assert client.post("/api/admin/shows", json={"title": "Тест", "trailer_url": "https://cdn.example.org/clip.webm"}, headers=admin_headers).status_code == 200

import pytest
from fastapi.testclient import TestClient

import main
from services import minio_service

client = TestClient(main.app)


def test_init(monkeypatch):
    monkeypatch.setattr(minio_service, "init_multipart", lambda fn, ct: ("uid-1", "key-1"))
    r = client.post(
        "/api/v1/upload/init",
        json={"filename": "recording.webm", "chunk_count": 3, "content_type": "video/webm"},
    )
    assert r.status_code == 200
    assert r.json() == {"upload_id": "uid-1", "object_key": "key-1"}


def test_chunk_final_small_ok(monkeypatch):
    # is_final parts may be < 5 MiB.
    monkeypatch.setattr(minio_service, "upload_part", lambda uid, pn, data: "etag-1")
    r = client.post(
        "/api/v1/upload/chunk",
        data={"upload_id": "uid-1", "part_number": "1", "is_final": "true"},
        files={"chunk_file": ("part", b"small", "application/octet-stream")},
    )
    assert r.status_code == 200
    assert r.json() == {"part_number": 1, "etag": "etag-1"}


def test_chunk_nonfinal_too_small(monkeypatch):
    aborted = {}
    monkeypatch.setattr(minio_service, "abort_multipart", lambda uid: aborted.update(id=uid))
    monkeypatch.setattr(
        minio_service, "upload_part",
        lambda *a, **k: pytest.fail("upload_part must not run for an undersized non-final part"),
    )
    r = client.post(
        "/api/v1/upload/chunk",
        data={"upload_id": "uid-1", "part_number": "1", "is_final": "false"},
        files={"chunk_file": ("part", b"x" * 100, "application/octet-stream")},
    )
    assert r.status_code == 400
    assert r.json()["message"] == "part too small"
    assert aborted["id"] == "uid-1"


def test_complete(monkeypatch):
    monkeypatch.setattr(minio_service, "complete_multipart", lambda uid, parts: "key-1")
    r = client.post(
        "/api/v1/upload/complete",
        json={"upload_id": "uid-1", "parts": [{"part_number": 1, "etag": "e1"}]},
    )
    assert r.status_code == 200
    assert r.json() == {"success": True, "object_key": "key-1"}
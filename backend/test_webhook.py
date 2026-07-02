import pytest
from fastapi.testclient import TestClient

import main
from services import event_service

client = TestClient(main.app)

URL = "/api/v1/webhooks/minio"


def _complete_event(key="20260701T120000Z-recording.webm", etag="etag-2", seq="seq-1"):
    return {
        "EventName": "s3:ObjectCreated:CompleteMultipartUpload",
        "Records": [
            {
                "eventName": "s3:ObjectCreated:CompleteMultipartUpload",
                "s3": {
                    "bucket": {"name": "recordings"},
                    "object": {"key": key, "size": 5_300_000, "eTag": etag, "sequencer": seq},
                },
            }
        ],
    }


@pytest.fixture(autouse=True)
def _clear():
    event_service.reset_seen()
    yield
    event_service.reset_seen()


def test_multipart_completion_detected():
    r = client.post(URL, json=_complete_event())
    assert r.status_code == 200
    body = r.json()
    assert body["success"] is True and body["processed"] == 1
    e = body["events"][0]
    assert e["is_multipart_complete"] is True
    assert e["bucket"] == "recordings"
    assert e["object_key"] == "20260701T120000Z-recording.webm"
    assert e["size"] == 5_300_000 and e["etag"] == "etag-2"
    assert e["duplicate"] is False


def test_url_encoded_key_decoded():
    r = client.post(URL, json=_complete_event(key="my+tab+recording.webm"))
    assert r.json()["events"][0]["object_key"] == "my tab recording.webm"


def test_duplicate_handling():
    payload = _complete_event()
    first = client.post(URL, json=payload).json()["events"][0]
    second = client.post(URL, json=payload).json()["events"][0]
    assert first["duplicate"] is False
    assert second["duplicate"] is True


def test_test_event_no_records():
    r = client.post(URL, json={"EventName": "s3:TestEvent", "Records": []})
    assert r.status_code == 200
    assert r.json()["events"] == []


def test_non_multipart_event_processed_but_not_flagged():
    payload = _complete_event()
    payload["Records"][0]["eventName"] = "s3:ObjectCreated:Put"
    payload["Records"][0]["s3"]["object"]["sequencer"] = "seq-put"
    e = client.post(URL, json=payload).json()["events"][0]
    assert e["is_multipart_complete"] is False


def test_malformed_payload_handled():
    r = client.post(URL, content=b"not json", headers={"content-type": "application/json"})
    assert r.status_code == 400
    assert r.json()["success"] is False

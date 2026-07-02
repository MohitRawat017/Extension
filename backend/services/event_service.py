"""MinIO bucket-notification handling: metadata extraction, multipart-completion
detection, and in-memory de-duplication.

Separate from the Phase 6 upload logic (services/minio_service.py). De-dupe state
is in-memory and non-persistent (acceptable for the local MVP).
"""

import logging
from urllib.parse import unquote_plus

logger = logging.getLogger("upload")

MULTIPART_COMPLETE_EVENT = "s3:ObjectCreated:CompleteMultipartUpload"

# Keys of events already processed, to ignore MinIO's at-least-once duplicates.
_seen_events = set()


def _dedupe_key(record):
    s3 = record.get("s3", {})
    obj = s3.get("object", {})
    bucket = s3.get("bucket", {}).get("name", "")
    key = obj.get("key", "")
    # sequencer is MinIO's per-object ordering token; fall back to eTag.
    token = obj.get("sequencer") or obj.get("eTag") or ""
    return f"{bucket}/{key}#{token}"


def extract_event(record):
    """Normalize one MinIO notification record into flat metadata."""
    event_name = record.get("eventName", "")
    s3 = record.get("s3", {})
    obj = s3.get("object", {})
    raw_key = obj.get("key", "")
    return {
        "event_name": event_name,
        "bucket": s3.get("bucket", {}).get("name"),
        "object_key": unquote_plus(raw_key) if raw_key else raw_key,
        "size": obj.get("size"),
        "etag": obj.get("eTag"),
        "sequencer": obj.get("sequencer"),
        "is_multipart_complete": event_name == MULTIPART_COMPLETE_EVENT,
    }


def handle_record(record):
    """Process one record; returns metadata with a `duplicate` flag."""
    meta = extract_event(record)
    key = _dedupe_key(record)

    if key in _seen_events:
        logger.info("[WEBHOOK] duplicate ignored: %s", meta["object_key"])
        meta["duplicate"] = True
        return meta

    _seen_events.add(key)
    meta["duplicate"] = False

    if meta["is_multipart_complete"]:
        logger.info(
            "[WEBHOOK] multipart completed: %s size=%s etag=%s",
            meta["object_key"], meta["size"], meta["etag"],
        )
    else:
        logger.info("[WEBHOOK] event received: %s %s", meta["event_name"], meta["object_key"])

    return meta


def reset_seen():
    """Test helper to clear de-dupe state."""
    _seen_events.clear()

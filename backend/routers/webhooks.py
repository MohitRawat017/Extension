"""Receives MinIO bucket-notification webhooks.

Endpoint: POST /api/v1/webhooks/minio
Subscribed event: s3:ObjectCreated:CompleteMultipartUpload (see
infrastructure configuration / configure_minio_notifications.py).
"""

import logging

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse

from services import event_service

logger = logging.getLogger("upload")

router = APIRouter(prefix="/api/v1/webhooks", tags=["webhooks"])


@router.post("/minio")
async def minio_webhook(request: Request):
    try:
        payload = await request.json()
    except Exception:
        logger.warning("[WEBHOOK] invalid JSON payload")
        return JSONResponse(
            status_code=400, content={"success": False, "message": "invalid payload"}
        )

    if not isinstance(payload, dict):
        logger.warning("[WEBHOOK] unexpected payload type: %s", type(payload).__name__)
        return JSONResponse(
            status_code=400, content={"success": False, "message": "invalid payload"}
        )

    records = payload.get("Records")
    # MinIO posts an s3:TestEvent (no "Records") when the webhook is first wired up.
    if not records:
        logger.info("[WEBHOOK] received non-record event (test/ping)")
        return {"success": True, "message": "no records", "events": []}

    events = [event_service.handle_record(r) for r in records]
    completed = [e for e in events if e["is_multipart_complete"] and not e["duplicate"]]
    logger.info(
        "[WEBHOOK] processed %d record(s), %d new multipart completion(s)",
        len(events), len(completed),
    )
    return {"success": True, "processed": len(events), "events": events}

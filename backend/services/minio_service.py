"""MinIO multipart upload service backed by boto3 (S3-compatible).

The browser never talks to MinIO directly (Phase 6 Decision 3); the extension
drives these operations through the FastAPI router. Upload session state
(object_key + parts) is held in memory keyed by upload_id. This is intentionally
non-persistent: a backend restart loses in-flight uploads, which is acceptable
for the local internal MVP.
"""

import logging
from datetime import datetime, timezone

import boto3
from botocore.client import Config
from botocore.exceptions import ClientError

from config import settings

logger = logging.getLogger("upload")

# S3/MinIO require every multipart part except the last to be >= 5 MiB.
MIN_PART_SIZE_BYTES = 5 * 1024 * 1024

_client = boto3.client(
    "s3",
    endpoint_url=settings.minio_endpoint,
    aws_access_key_id=settings.minio_access_key,
    aws_secret_access_key=settings.minio_secret_key,
    region_name="us-east-1",
    config=Config(signature_version="s3v4"),
)

# upload_id -> {"object_key": str, "parts": [{"PartNumber": int, "ETag": str}]}
_uploads = {}


def ensure_bucket():
    try:
        _client.head_bucket(Bucket=settings.minio_bucket)
    except ClientError:
        _client.create_bucket(Bucket=settings.minio_bucket)


def init_multipart(filename, content_type):
    ensure_bucket()
    stamp = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
    object_key = f"{stamp}-{filename}"
    response = _client.create_multipart_upload(
        Bucket=settings.minio_bucket,
        Key=object_key,
        ContentType=content_type,
    )
    upload_id = response["UploadId"]
    _uploads[upload_id] = {"object_key": object_key, "parts": []}
    logger.info("[UPLOAD] multipart initialized %s %s", upload_id, object_key)
    return upload_id, object_key


def upload_part(upload_id, part_number, data):
    state = _uploads[upload_id]
    logger.info("[UPLOAD] uploading part: %s", part_number)
    response = _client.upload_part(
        Bucket=settings.minio_bucket,
        Key=state["object_key"],
        UploadId=upload_id,
        PartNumber=part_number,
        Body=data,
    )
    etag = response["ETag"]
    state["parts"].append({"PartNumber": part_number, "ETag": etag})
    logger.info("[UPLOAD] part uploaded: %s", part_number)
    return etag


def complete_multipart(upload_id, parts):
    state = _uploads[upload_id]
    ordered = sorted(parts, key=lambda p: p["PartNumber"])
    _client.complete_multipart_upload(
        Bucket=settings.minio_bucket,
        Key=state["object_key"],
        UploadId=upload_id,
        MultipartUpload={"Parts": ordered},
    )
    object_key = state["object_key"]
    _uploads.pop(upload_id, None)
    logger.info("[UPLOAD] multipart completed %s", object_key)
    return object_key


def abort_multipart(upload_id):
    """Best-effort cleanup of a dangling multipart upload."""
    state = _uploads.get(upload_id)
    if state is None:
        return
    try:
        _client.abort_multipart_upload(
            Bucket=settings.minio_bucket,
            Key=state["object_key"],
            UploadId=upload_id,
        )
        logger.info("[UPLOAD] multipart aborted %s", upload_id)
    except ClientError:
        logger.exception("[UPLOAD] abort failed %s", upload_id)
    finally:
        _uploads.pop(upload_id, None)
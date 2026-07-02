"""Multipart upload API: init -> chunk(s) -> complete, with abort cleanup."""

import logging

from fastapi import APIRouter, File, Form, UploadFile
from fastapi.responses import JSONResponse

from schemas.upload import (
    ChunkUploadResponse,
    CompleteUploadRequest,
    CompleteUploadResponse,
    InitUploadRequest,
    InitUploadResponse,
)
from services import minio_service

logger = logging.getLogger("upload")

router = APIRouter(prefix="/api/v1/upload", tags=["upload"])


@router.post("/init", response_model=InitUploadResponse)
def init_upload(body: InitUploadRequest):
    try:
        upload_id, object_key = minio_service.init_multipart(
            body.filename, body.content_type
        )
        return InitUploadResponse(upload_id=upload_id, object_key=object_key)
    except Exception:
        logger.exception("init failed")
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "upload init failed"},
        )


@router.post("/chunk", response_model=ChunkUploadResponse)
async def upload_chunk(
    upload_id: str = Form(...),
    part_number: int = Form(...),
    is_final: bool = Form(False),
    chunk_file: UploadFile = File(...),
):
    data = await chunk_file.read()

    # S3/MinIO reject non-final parts smaller than 5 MiB. Fail fast and clean up.
    if not is_final and len(data) < minio_service.MIN_PART_SIZE_BYTES:
        minio_service.abort_multipart(upload_id)
        return JSONResponse(
            status_code=400,
            content={"success": False, "message": "part too small"},
        )

    try:
        etag = minio_service.upload_part(upload_id, part_number, data)
        return ChunkUploadResponse(part_number=part_number, etag=etag)
    except Exception:
        logger.exception("chunk upload failed")
        minio_service.abort_multipart(upload_id)
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "chunk upload failed"},
        )


@router.post("/complete", response_model=CompleteUploadResponse)
def complete_upload(body: CompleteUploadRequest):
    try:
        parts = [
            {"PartNumber": p.part_number, "ETag": p.etag} for p in body.parts
        ]
        object_key = minio_service.complete_multipart(body.upload_id, parts)
        return CompleteUploadResponse(success=True, object_key=object_key)
    except Exception:
        logger.exception("completion failed")
        minio_service.abort_multipart(body.upload_id)
        return JSONResponse(
            status_code=500,
            content={"success": False, "message": "upload completion failed"},
        )


@router.post("/abort")
def abort_upload(upload_id: str = Form(...)):
    minio_service.abort_multipart(upload_id)
    return {"success": True, "message": "upload aborted"}
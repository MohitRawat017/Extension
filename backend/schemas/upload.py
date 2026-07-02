"""Pydantic request/response models for the multipart upload API."""

from pydantic import BaseModel


class InitUploadRequest(BaseModel):
    filename: str
    chunk_count: int
    content_type: str


class InitUploadResponse(BaseModel):
    upload_id: str
    object_key: str


class ChunkUploadResponse(BaseModel):
    part_number: int
    etag: str


class CompletePart(BaseModel):
    part_number: int
    etag: str


class CompleteUploadRequest(BaseModel):
    upload_id: str
    parts: list[CompletePart]


class CompleteUploadResponse(BaseModel):
    success: bool
    object_key: str
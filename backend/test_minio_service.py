import pytest
from botocore.exceptions import BotoCoreError, ClientError

from config import settings
from services import minio_service


def _minio_up():
    try:
        minio_service.ensure_bucket()
        return True
    except (BotoCoreError, ClientError, OSError):
        return False


pytestmark = pytest.mark.skipif(not _minio_up(), reason="MinIO not reachable")


def test_multipart_roundtrip():
    upload_id, object_key = minio_service.init_multipart(
        "test-roundtrip.bin", "application/octet-stream"
    )
    part1 = b"a" * minio_service.MIN_PART_SIZE_BYTES  # 5 MiB non-final part
    part2 = b"b" * 1024                               # small final part
    e1 = minio_service.upload_part(upload_id, 1, part1)
    e2 = minio_service.upload_part(upload_id, 2, part2)
    key = minio_service.complete_multipart(
        upload_id,
        [{"PartNumber": 1, "ETag": e1}, {"PartNumber": 2, "ETag": e2}],
    )
    try:
        head = minio_service._client.head_object(Bucket=settings.minio_bucket, Key=key)
        assert head["ContentLength"] == len(part1) + len(part2)
    finally:
        minio_service._client.delete_object(Bucket=settings.minio_bucket, Key=key)
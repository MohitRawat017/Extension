"""Bind the 'recordings' bucket's multipart-completion event to the MinIO webhook
target. Run ONCE after MinIO is up with the webhook target enabled (see
infrastructure/docker-compose.yml: MINIO_NOTIFY_WEBHOOK_*_RECORDINGS).

    python configure_minio_notifications.py

Subscribes exactly: s3:ObjectCreated:CompleteMultipartUpload -> arn:minio:sqs::RECORDINGS:webhook
Reuses the Phase 6 boto3 client (read-only import; does not modify upload logic).
"""

import sys

from botocore.exceptions import ClientError

from config import settings
from services.minio_service import _client, ensure_bucket

ARN = "arn:minio:sqs::RECORDINGS:webhook"
EVENT = "s3:ObjectCreated:CompleteMultipartUpload"


def main():
    ensure_bucket()
    try:
        _client.put_bucket_notification_configuration(
            Bucket=settings.minio_bucket,
            NotificationConfiguration={
                "QueueConfigurations": [
                    {
                        "Id": "recordings-multipart-complete",
                        "QueueArn": ARN,
                        "Events": [EVENT],
                    }
                ]
            },
            SkipDestinationValidation=True,
        )
    except ClientError as exc:
        print("FAILED to set notification:", exc.response.get("Error", {}))
        print("Hint: ensure MinIO was (re)started with the webhook target enabled "
              "(MINIO_NOTIFY_WEBHOOK_ENABLE_RECORDINGS=on) so the ARN exists.")
        sys.exit(2)

    cfg = _client.get_bucket_notification_configuration(Bucket=settings.minio_bucket)
    queues = cfg.get("QueueConfigurations", [])
    ok = any(q.get("QueueArn") == ARN and EVENT in q.get("Events", []) for q in queues)
    print("bucket:", settings.minio_bucket)
    print("queue configurations:", queues)
    print("notification configured:", ok)
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()

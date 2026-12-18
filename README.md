# Chrome Recorder MVP

A Chrome Manifest V3 extension that records the current tab and uploads the
recording to MinIO in multipart parts through a local FastAPI backend.

This is a local development MVP. It is not hardened for public deployment.

## What it does

- **Record the active tab:** the popup starts and stops a recording. An offscreen
  document captures the tab audio and video stream with `chrome.tabCapture` and
  records it with `MediaRecorder` as `video/webm`.
- **Upload in multipart parts:** after recording stops, small recorder chunks are
  grouped into parts of at least 5 MiB (the last part may be smaller). The
  extension calls the backend `init` → `chunk` → `complete` flow. Failed uploads
  can be retried from the popup.
- **MinIO webhook:** the backend also exposes a webhook endpoint for MinIO bucket
  notifications. It normalizes `s3:ObjectCreated:CompleteMultipartUpload`
  records and ignores duplicate events in memory.
- **Developer panel:** set `DEBUG_MODE = true` in
  `extension/shared/config.js` to show all step-by-step controls (ping, stream
  status, download recording, upload queue) in the popup.

## Repository layout

```text
Extension/
├── extension/                  # Chrome extension (Manifest V3)
│   ├── manifest.json
│   ├── popup/                  # Popup UI and production flow
│   ├── background/             # Service worker (tabCapture + message routing)
│   ├── offscreen/              # MediaRecorder, chunk queue, multipart upload
│   ├── permission/             # Experimental microphone page (unused)
│   └── shared/                 # Constants, message types, coalesce planner + test
├── backend/                    # FastAPI app
│   ├── main.py                 # App, CORS, /health
│   ├── config.py               # Reads infrastructure/.env
│   ├── routers/                # upload.py, webhooks.py
│   ├── services/               # minio_service.py, event_service.py
│   ├── schemas/upload.py
│   ├── configure_minio_notifications.py
│   └── test_*.py               # Router, webhook and MinIO integration tests
├── infrastructure/
│   ├── docker-compose.yml      # Local MinIO with webhook target enabled
│   ├── .env.example            # Backend MinIO settings template
│   └── README.md               # Older infrastructure notes
└── pyproject.toml
```

## Prerequisites

- Python 3.12+ (`.python-version` is `3.12`)
- Docker (for the local MinIO container)
- Google Chrome or another Chromium browser
- Node.js 18+ (optional, for the extension shared-logic unit test)

## Setup

### 1. Start MinIO

```bash
cd infrastructure
docker compose up -d
```

MinIO runs at `http://localhost:9000` (API) and `http://localhost:9001`
(console) with the development credentials from `docker-compose.yml`
(`admin` / `admin12345`). The compose file also enables a webhook target that
points to `http://host.docker.internal:8000/api/v1/webhooks/minio`.

### 2. Configure backend environment

Create `infrastructure/.env` from the example:

```bash
cp infrastructure/.env.example infrastructure/.env
```

```dotenv
MINIO_ENDPOINT=http://localhost:9000
MINIO_ACCESS_KEY=admin
MINIO_SECRET_KEY=admin12345
MINIO_BUCKET=recordings
```

`backend/config.py` loads these four variables from `infrastructure/.env`
(relative to the `backend/` directory's parent). The bucket is created
automatically on the first upload if it does not exist.

### 3. Run the backend

From the `backend/` directory:

```bash
python -m venv .venv
# Windows: .venv\Scripts\activate
source .venv/bin/activate
pip install fastapi "uvicorn[standard]" boto3 pydantic-settings python-multipart pytest httpx
uvicorn main:app --reload --port 8000
```

Verify the health check:

```bash
curl http://localhost:8000/health
# {"status":"healthy"}
```

Optional: bind the MinIO bucket event to the webhook target (run once after
MinIO and the backend are up, from `backend/`):

```bash
python configure_minio_notifications.py
```

This subscribes the bucket to
`s3:ObjectCreated:CompleteMultipartUpload` for target
`arn:minio:sqs::RECORDINGS:webhook`.

### 4. Load the extension

1. Open `chrome://extensions`.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.
4. Pin the extension popup and click **Start Recording**.
5. Click **Stop Recording** to finish and start the upload.

The manifest allows host access only to `http://localhost:8000/*`. Update
`extension/manifest.json` and `extension/shared/multipart_constants.js` if the
backend runs on another origin.

## API

Base URL: `http://localhost:8000`. There is no authentication; use local
development only.

| Method | Path | Request | Response |
|---|---|---|---|
| `GET` | `/health` | — | `{"status":"healthy"}` |
| `POST` | `/api/v1/upload/init` | JSON `{filename, chunk_count, content_type}` | `{upload_id, object_key}` |
| `POST` | `/api/v1/upload/chunk` | multipart form `upload_id`, `part_number`, `is_final`, `chunk_file` | `{part_number, etag}` |
| `POST` | `/api/v1/upload/complete` | JSON `{upload_id, parts: [{part_number, etag}]}` | `{success, object_key}` |
| `POST` | `/api/v1/upload/abort` | form `upload_id` | `{success, message}` |
| `POST` | `/api/v1/webhooks/minio` | MinIO bucket notification JSON | processed event metadata |

Non-final parts smaller than 5 MiB return HTTP 400 and abort the upload.
Upload session state and webhook deduplication state are kept in memory.

## Tests

Backend (from `backend/`, with `infrastructure/.env` present or the same
variables exported):

```bash
pytest test_upload_router.py test_webhook.py
pytest test_minio_service.py   # real multipart round trip; skipped if MinIO is not reachable
```

Extension shared logic:

```bash
cd extension/shared
node coalesce.test.mjs
```

## Configuration

| Setting | Where | Default | Purpose |
|---|---|---|---|
| `MINIO_ENDPOINT` | `infrastructure/.env` | — (required) | MinIO S3 endpoint |
| `MINIO_ACCESS_KEY` | `infrastructure/.env` | — (required) | MinIO access key |
| `MINIO_SECRET_KEY` | `infrastructure/.env` | — (required) | MinIO secret key |
| `MINIO_BUCKET` | `infrastructure/.env` | — (required) | Target bucket, e.g. `recordings` |
| `DEBUG_MODE` | `extension/shared/config.js` | `false` | `false` = production popup, `true` = full developer panel |
| `UPLOAD_POLL_INTERVAL_MS` | `extension/shared/config.js` | `750` | Popup upload progress poll interval |
| `STOP_SETTLE_MS` | `extension/shared/config.js` | `1200` | Wait after stop before final chunk handling |

## Limitations

- **Local MVP only:** CORS is `allow_origins=["*"]`, all endpoints are
  unauthenticated, and the MinIO webhook does not verify a shared secret.
- **State is in memory:** a backend restart loses in-flight multipart upload
  sessions and webhook deduplication state.
- **No production hardening:** no persistence, no database, no automated tests
  for the popup/offscreen browser code. The extension records `video/webm` only.
- **Microphone capture is experimental:** `extension/permission/` is kept in the
  repo but is not reachable from the popup; it captures the current tab only.
- **Webhook needs host networking:** on Linux, `host.docker.internal` resolves
  through the `extra_hosts` mapping in `docker-compose.yml`.
- **No license file** is present in this repository.

## Related docs

- [`infrastructure/README.md`](infrastructure/README.md) has shorter notes for
  starting MinIO and the backend.

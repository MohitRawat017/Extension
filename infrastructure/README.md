# Infrastructure — Local Development

Local MinIO object storage for the Chrome Recorder MVP.

## Start MinIO

```bash
docker compose up -d
docker ps
```

- API:     http://localhost:9000
- Console: http://localhost:9001

Login with the credentials in `docker-compose.yml`:

- username: `admin`
- password: `admin12345`

## Bucket

Create a bucket named `recordings` via the Console (Buckets → Create Bucket).

## Stop / reset

```bash
docker compose down          # stop, keep data
docker compose down -v       # stop and delete the minio_data volume
```

## Backend (FastAPI)

Run from the `backend/` directory:

```bash
pip install fastapi uvicorn
uvicorn main:app --reload
```

Verify: http://localhost:8000/health → `{"status": "healthy"}`

## Environment

`.env` holds development-only credentials and the webhook URL used by later phases.
Do not commit it to a remote.

"""Application settings, loaded from the shared infrastructure/.env file."""

from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# infrastructure/.env lives one directory up from backend/.
ENV_PATH = Path(__file__).resolve().parent.parent / "infrastructure" / ".env"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ENV_PATH, extra="ignore")

    minio_endpoint: str
    minio_access_key: str
    minio_secret_key: str
    minio_bucket: str


settings = Settings()
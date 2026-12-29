import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent


def _parse_cors_origins() -> list[str]:
    raw = os.environ.get("AMAN_CRM_CORS_ORIGINS", "").strip()
    if raw:
        return [o.strip() for o in raw.split(",") if o.strip()]
    return [
        "https://accountsup.com",
        "https://www.accountsup.com",
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "http://localhost:3000",
    ]


class Settings(BaseSettings):
    APP_NAME: str = "AMAN CRM"
    APP_VERSION: str = "1.0.0"
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Database: SQLite by default, can be swapped to PostgreSQL via DATABASE_URL
    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'aman_crm.db'}"

    # Security
    SECRET_KEY: str = os.environ.get("AMAN_CRM_SECRET_KEY", secrets.token_urlsafe(32))
    GOOGLE_SHEET_SECRET: str = os.environ.get("GOOGLE_SHEET_SECRET", "")
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12  # 12 hours
    DEVICE_TOKEN_EXPIRE_DAYS: int = 30

    # CORS - production domains + regex for local LAN/dev IPs
    CORS_ORIGINS: list[str] = _parse_cors_origins()
    CORS_ORIGIN_REGEX: str = r"^https?://(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$"

    # Backups
    BACKUP_DIR: Path = BASE_DIR / "backups"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
settings.BACKUP_DIR.mkdir(parents=True, exist_ok=True)

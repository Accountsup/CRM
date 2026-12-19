import os
import secrets
from pathlib import Path
from pydantic_settings import BaseSettings

BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    APP_NAME: str = "AMAN CRM"
    APP_VERSION: str = "1.0.0"
    HOST: str = "0.0.0.0"
    PORT: int = 8000

    # Database: SQLite by default, can be swapped to PostgreSQL via DATABASE_URL
    DATABASE_URL: str = f"sqlite:///{BASE_DIR / 'aman_crm.db'}"

    # Security
    SECRET_KEY: str = os.environ.get("AMAN_CRM_SECRET_KEY", secrets.token_urlsafe(32))
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 60 * 12  # 12 hours
    DEVICE_TOKEN_EXPIRE_DAYS: int = 30

    # CORS - configurable for LAN IPs
    CORS_ORIGINS: list[str] = ["*"]

    # Backups
    BACKUP_DIR: Path = BASE_DIR / "backups"

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
settings.BACKUP_DIR.mkdir(parents=True, exist_ok=True)

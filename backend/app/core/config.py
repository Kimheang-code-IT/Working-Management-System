from functools import lru_cache
from pathlib import Path

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

DEV_SECRET = "development-only-secret-do-not-use-in-production"


class Settings(BaseSettings):
    """All configuration comes from WMS_* environment variables (see .env.example)."""

    model_config = SettingsConfigDict(env_prefix="WMS_", env_file=("../.env", ".env"), extra="ignore")

    environment: str = "development"
    database_url: str = "postgresql+psycopg://wms:wms@localhost:5434/wms"
    secret_key: str = DEV_SECRET
    # Comma-separated browser origins that may call the API.
    allowed_origins: str = "http://localhost:3000"
    storage_dir: Path = Path("storage")
    max_upload_mb: int = 20
    # Encrypts backups and the Telegram bot token. Without it both features are unavailable. Losing it makes every
    # backup unreadable, so keep a copy away from this server.
    encryption_key: str = ""
    # Private folder for backups and the record of backup and restore jobs. Never inside storage_dir or a web folder.
    backup_dir: Path = Path("data/backups")
    # A second place for the encrypted archives, normally a mounted network share.
    backup_offsite_dir: Path | None = None
    # Largest archive that may be uploaded or unpacked.
    max_backup_mb: int = 10240
    # How long the database replaced by a restore is kept, so the restore can be undone.
    rollback_days: int = 7
    # Address of the web app, for links in Telegram messages. Unset: the first allowed origin.
    app_url: str = ""
    telegram_api_url: str = "https://api.telegram.org"
    session_hours: int = 12
    # Secure cookies need HTTPS. Unset: on in production, off in development.
    cookie_secure: bool | None = None
    # Number of trusted reverse proxies in front of the API that append to X-Forwarded-For.
    trusted_proxies: int = 0
    api_docs: bool | None = None

    @property
    def production(self) -> bool:
        return self.environment == "production"

    @property
    def origins(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.allowed_origins.split(",") if o.strip()]

    @property
    def app_address(self) -> str:
        return (self.app_url or next(iter(self.origins), "")).rstrip("/")

    @property
    def secure_cookies(self) -> bool:
        return self.production if self.cookie_secure is None else self.cookie_secure

    @property
    def docs_enabled(self) -> bool:
        return not self.production if self.api_docs is None else self.api_docs

    @field_validator("backup_offsite_dir", mode="before")
    @classmethod
    def empty_is_none(cls, value):
        return value or None

    @model_validator(mode="after")
    def check(self):
        if self.environment not in ("development", "production", "test"):
            raise ValueError("WMS_ENVIRONMENT must be development, production or test")
        if self.encryption_key and (len(self.encryption_key) < 32 or self.encryption_key == self.secret_key):
            raise ValueError("WMS_ENCRYPTION_KEY must have at least 32 characters and differ from WMS_SECRET_KEY")
        if self.backup_dir.resolve().is_relative_to(self.storage_dir.resolve()):
            raise ValueError("WMS_BACKUP_DIR can't be inside WMS_STORAGE_DIR")
        if self.production:
            weak = self.secret_key == DEV_SECRET or "change" in self.secret_key.lower() or len(self.secret_key) < 32
            if weak:
                raise ValueError("Set WMS_SECRET_KEY to a random value of at least 32 characters in production")
            if "*" in self.allowed_origins:
                raise ValueError("WMS_ALLOWED_ORIGINS must list exact origins")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

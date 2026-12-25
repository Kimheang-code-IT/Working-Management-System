from functools import lru_cache
from pathlib import Path

from pydantic import model_validator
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
    def secure_cookies(self) -> bool:
        return self.production if self.cookie_secure is None else self.cookie_secure

    @property
    def docs_enabled(self) -> bool:
        return not self.production if self.api_docs is None else self.api_docs

    @model_validator(mode="after")
    def check(self):
        if self.environment not in ("development", "production", "test"):
            raise ValueError("WMS_ENVIRONMENT must be development, production or test")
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

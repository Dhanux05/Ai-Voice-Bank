"""Application settings (read from backend/.env or environment variables)."""
import os
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[1]      # .../voice Bank/backend
BASE_DIR = BACKEND_DIR.parent                          # .../voice Bank
ON_VERCEL = bool(os.environ.get("VERCEL"))   # set by Vercel itself


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=str(BACKEND_DIR / ".env"), extra="ignore")

    # "production" enforces strong secrets, hides the API docs and sends HSTS
    app_env: str = "development"

    # Storage / serving
    db_path: str = str(BASE_DIR / "bank.db")
    # Turso (hosted SQLite). When the URL is set it is used instead of db_path.
    turso_database_url: str = ""
    turso_auth_token: str = ""
    web_dir: str = str(BASE_DIR / "web")
    port: int = 5000
    cors_origins: str = (
        "http://localhost:5000,http://127.0.0.1:5000,http://localhost:5501,http://127.0.0.1:5501"
    )

    # Security
    admin_token: str = ""
    secret_key: str = "dev-secret-change-me"
    session_minutes: int = 60
    max_pin_attempts: int = 5
    lock_minutes: int = 15
    login_per_minute: int = 15                  # per IP address
    register_per_hour: int = 20                 # per IP address
    admin_failures_per_15_min: int = 10         # per IP address

    # Money rules
    max_amount: int = 10_000_000          # rupees, per transaction
    confirm_ttl_seconds: int = 120

    # Face authentication: money movement needs the PIN plus a matching face.
    # The browser turns a camera frame into 128 numbers (a "descriptor"); only those numbers are stored.
    face_required: bool = True
    face_match_threshold: float = 0.5     # max Euclidean distance between two descriptors (lower = stricter)

    # Risk thresholds (score 0-100)
    risk_medium: int = 30
    risk_high: int = 60
    tz_offset_minutes: int = 330          # IST, used for the "unusual hour" rule

    # Text to speech (Microsoft Edge neural voices through the edge-tts package)
    tts_cache_dir: str = "/tmp/tts_cache" if ON_VERCEL else str(BACKEND_DIR / "tts_cache")
    tts_voice_en: str = "en-IN-NeerjaNeural"
    tts_voice_hi: str = "hi-IN-SwaraNeural"
    tts_voice_kn: str = "kn-IN-SapnaNeural"
    tts_rate: str = "-5%"
    tts_max_chars: int = 400
    tts_per_minute: int = 90
    tts_cache_max_files: int = 500

    @property
    def is_production(self) -> bool:
        return ON_VERCEL or self.app_env.strip().lower() == "production"   # a public deploy is never "development"

    def production_problems(self) -> list[str]:
        problems = []
        if self.secret_key == "dev-secret-change-me" or self.secret_key.startswith("replace-") or len(self.secret_key) < 32:
            problems.append("SECRET_KEY must be a random value of at least 32 characters")
        if self.admin_token.startswith("replace-") or len(self.admin_token) < 24:
            problems.append("ADMIN_TOKEN must be a random value of at least 24 characters")
        return problems


settings = Settings()

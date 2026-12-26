from functools import lru_cache

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=(".env", "../../.env"), extra="ignore")

    elora_env: str = "development"
    database_url: str = "postgresql+asyncpg://elora:elora_dev_password@localhost:5440/elora"
    redis_url: str = "redis://localhost:6390/0"
    jwt_secret: str
    data_encryption_secret: str
    web_origin: str = "http://localhost:3000"
    access_token_minutes: int = 15
    refresh_token_days: int = 30

    neo4j_uri: str = ""
    neo4j_username: str = "neo4j"
    neo4j_password: str = ""

    s3_endpoint: str = "http://localhost:9010"
    s3_public_endpoint: str = ""
    s3_bucket: str = "elora-media"
    s3_access_key: str = ""
    s3_secret_key: str = ""
    media_url_seconds: int = 600

    livekit_url: str = "ws://localhost:7880"
    livekit_internal_url: str = ""
    livekit_api_key: str = ""
    livekit_api_secret: str = ""

    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_llm_model: str = "sarvam-105b"
    sarvam_voice_llm_model: str = "sarvam-105b-conversations"
    sarvam_stt_model: str = "saaras:v4"
    sarvam_embedding_model: str = "embeddinggemma-2"
    embedding_dimension: int = 768
    ai_daily_request_limit: int = 300
    translation_daily_limit: int = 500  # messages per author, counted apart from April
    server_daily_ai_limit: int = 0  # requests to Sarvam a day for everyone together, by the Indian day; 0 means no limit

    demo_visits_per_day: int = 0  # private copies of the invented family anyone may open without an account; 0 is off
    demo_hours: int = 24  # how long each copy lives
    demo_daily_ai_limit: int = 500  # requests to Sarvam a day for all demo visitors together, inside the server's limit

    voice_cloning_provider: str = "disabled"
    voice_cloning_api_key: str = ""

    # No bundled verifier exists yet. "dev_mock" accepts any speaker and is refused outside development.
    speaker_verification_provider: str = "disabled"

    firebase_service_account: str = ""  # the JSON file from Firebase, in base64; empty means no push to phones
    firebase_url: str = "https://fcm.googleapis.com"

    otp_provider: str = "console"
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_from: str = ""
    otlp_endpoint: str = ""

    @property
    def is_dev(self) -> bool:
        return self.elora_env in ("development", "test")

    @property
    def ai_enabled(self) -> bool:
        return bool(self.sarvam_api_key)

    @model_validator(mode="after")
    def _refuse_unsafe_production(self):
        if len(self.jwt_secret) < 32 or len(self.data_encryption_secret) < 32:
            raise ValueError("JWT_SECRET and DATA_ENCRYPTION_SECRET must be at least 32 characters")
        if not self.is_dev:
            if "dev-only" in self.jwt_secret or "dev-only" in self.data_encryption_secret:
                raise ValueError("Development secrets cannot be used outside development")
            if self.otp_provider == "console":
                raise ValueError("OTP_PROVIDER=console exposes codes and is only allowed in development")
            if self.speaker_verification_provider == "dev_mock":
                raise ValueError("The mock speaker verifier is only allowed in development")
        return self


@lru_cache
def get_settings() -> Settings:
    return Settings()

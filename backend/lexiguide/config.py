"""Validate environment configuration before accepting any requests."""
from __future__ import annotations

from dataclasses import dataclass, field
import ipaddress
import math
import os
from pathlib import Path
import re
from typing import Mapping
import unicodedata
from urllib.parse import urlsplit


DEFAULT_MATERIAL_TUTOR_MODEL = "Qwen/Qwen3-30B-A3B-Instruct-2507"
DEFAULT_TUTOR_MODEL = "Qwen/Qwen3.8-27B"
DEFAULT_JUDGE_MODEL = "deepseek-ai/DeepSeek-V4.1-Flash"
DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS = 3500
LEGACY_MODEL = "zai-org/GLM-5.3-Flash"
MAX_SAFE_INTEGER = 9007199254740991


@dataclass(frozen=True, slots=True)
class Settings:
    mode: str = "production"
    profile: str = "demo"
    pilot_summary_days: int = 49
    pilot_review_days: int = 7
    pilot_backup_days: int = 7
    pilot_origin: str | None = None
    pilot_identity_source: str | None = None
    pilot_access_mode: str = "legacy"
    pilot_database_url: str | None = field(default=None, repr=False)
    wechat_app_id: str | None = None
    wechat_app_secret: str | None = field(default=None, repr=False)
    pilot_session_minutes: int = 60
    pilot_invite_minutes: int = 15
    pilot_registration_days: int = 365
    pilot_material_mode: str = "off"
    pilot_approval_ref: str | None = field(default=None, repr=False)
    pilot_photo_digests: tuple[str, ...] = field(default=(), repr=False)
    port: int = 3001
    host: str = "0.0.0.0"
    upstream: str = "https://api.siliconflow.cn"
    api_key: str | None = field(default=None, repr=False)
    tts_api_key: str | None = field(default=None, repr=False)
    static_dir: str | None = None
    data_dir: str = "data"
    skills_dir: str = "skills"
    tutor_model: str = DEFAULT_TUTOR_MODEL
    judge_model: str = DEFAULT_JUDGE_MODEL
    material_tutor_model: str = DEFAULT_MATERIAL_TUTOR_MODEL
    tutor_fallback_models: list[str] = field(default_factory=lambda: [DEFAULT_JUDGE_MODEL])
    judge_fallback_models: list[str] = field(default_factory=list)
    material_tutor_fallback_models: list[str] = field(default_factory=lambda: [DEFAULT_TUTOR_MODEL])
    model_attempt_timeout_ms: int = DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS
    session_cap_minutes: int = 20
    retention_days: int = 30
    max_turns: int = 60
    trust_proxy: bool = False
    turn_timeout_ms: int = 30000
    material_origin: str | None = None
    material_max_bytes: int = 15 * 1024 * 1024
    material_retention_days: int = 7
    allow_material_model: bool = False
    allow_material_layout_model: bool = False
    tesseract_path: str = "tesseract"


def _url(value: str):
    if not isinstance(value, str) or not value or any(ord(c) < 33 for c in value):
        raise ValueError("URL")
    parsed = urlsplit(value)
    if parsed.scheme.lower() not in ("https", "http") or not parsed.hostname:
        raise ValueError("URL")
    if parsed.username is not None or parsed.password is not None or "?" in value or "#" in value:
        raise ValueError("URL")
    # Accessing port also rejects malformed and out-of-range ports.
    _ = parsed.port
    return parsed


def normalize_material_origin(value: str) -> str:
    try:
        parsed = _url(value)
        if parsed.path not in ("", "/") or (parsed.scheme == "http" and parsed.hostname not in ("localhost", "127.0.0.1", "::1")):
            raise ValueError("origin")
        hostname = parsed.hostname.lower()
        host = f"[{hostname}]" if ":" in hostname else hostname
        default_port = 443 if parsed.scheme == "https" else 80
        port = f":{parsed.port}" if parsed.port is not None and parsed.port != default_port else ""
        return f"{parsed.scheme}://{host}{port}"
    except (ValueError, TypeError) as error:
        raise ValueError("MATERIAL_ORIGIN 必须是 HTTPS 来源或本机回环 HTTP 来源") from error


def get_settings(env: Mapping[str, str | None] | None = None) -> Settings:
    source = os.environ if env is None else env

    def value(name: str, fallback: str) -> str:
        return source.get(name) if source.get(name) is not None else fallback

    def integer(name: str, fallback: int, minimum: int, maximum: int = MAX_SAFE_INTEGER) -> int:
        raw = source.get(name)
        try:
            parsed = float(raw) if raw is not None else float(fallback)
            if raw == "" or not math.isfinite(parsed) or not parsed.is_integer() or not minimum <= parsed <= maximum:
                raise ValueError(name)
        except (TypeError, ValueError, OverflowError) as error:
            raise ValueError(f"{name} 必须是 {minimum}–{maximum} 之间的整数") from error
        return int(parsed)

    upstream = value("UPSTREAM", "https://api.siliconflow.cn")
    try:
        parsed = _url(upstream)
    except (ValueError, TypeError) as error:
        raise ValueError("UPSTREAM 必须是完整且不含凭据/查询串的 http(s) 地址") from error
    siliconflow = parsed.hostname in ("api.siliconflow.cn", "api.siliconflow.com")
    tutor = value("TUTOR_MODEL", "").strip() or (DEFAULT_TUTOR_MODEL if siliconflow else LEGACY_MODEL)
    judge = value("JUDGE_MODEL", "").strip() or (DEFAULT_JUDGE_MODEL if siliconflow else LEGACY_MODEL)
    material_tutor = value("MATERIAL_TUTOR_MODEL", "").strip() or DEFAULT_MATERIAL_TUTOR_MODEL

    def fallback_models(name: str, primary: str, defaults: list[str]) -> list[str]:
        raw = source.get(name)
        models = (defaults if siliconflow else []) if raw is None else ([part.strip() for part in raw.split(",")] if raw.strip() else [])
        if len(models) > 3 or any(not model or len(model) > 128 or any(c.isspace() or unicodedata.category(c) == "Cc" for c in model) for model in models):
            raise ValueError(f"{name} 须为最多 3 个逗号分隔的模型 ID")
        return [model for model in dict.fromkeys(models) if model != primary]

    for name in ("VITE_WADE_DEMO", "TRUST_PROXY", "MATERIAL_MODEL_ENABLED", "MATERIAL_LAYOUT_MODEL_ENABLED"):
        if source.get(name) is not None and source[name] not in ("0", "1"):
            raise ValueError(f"{name} 必须是 0 或 1")
    profile = value("APP_PROFILE", "demo")
    if profile not in ("demo", "pilot"):
        raise ValueError("APP_PROFILE 必须是 demo 或 pilot")
    pilot = profile == "pilot"
    review_days = integer("PILOT_REVIEW_DAYS", 7, 0, 365)
    summary_days = integer("PILOT_SUMMARY_DAYS", 49, 1, 3650)
    if pilot and (not source.get("PILOT_SUMMARY_DAYS") or summary_days < 42 + review_days):
        raise ValueError("PILOT_SUMMARY_DAYS 须显式批准并覆盖 42 天及复核期")
    mode = "development" if source.get("NODE_ENV") == "development" else "production"
    static = None if mode == "development" else Path(value("STATIC_DIR", "dist")).resolve()
    # Serving the demo bundle must remain safe after a separate process restart,
    # even when the normal environment has upload origins and upstream keys.
    demo_bundle = bool(static and (static / "wade-demo.json").is_file())
    demo = source.get("VITE_WADE_DEMO") == "1" or demo_bundle
    if static and demo and not demo_bundle:
        raise ValueError("VITE_WADE_DEMO=1 需要匹配的演示构建，请先构建演示版")
    data = Path(value("DATA_DIR", "data")).resolve()
    if demo:
        data = data / "wade-demo"
    identity = source.get("PILOT_IDENTITY_SOURCE")
    access_mode = value("PILOT_ACCESS_MODE", "legacy")
    if access_mode not in ("legacy", "rehearsal", "school") or (not pilot and access_mode != "legacy"):
        raise ValueError("PILOT_ACCESS_MODE 必须为 legacy、rehearsal 或 school，且仅用于试点")
    host = value("HOST", "127.0.0.1" if access_mode == "rehearsal" else "0.0.0.0")
    pilot_origin = database_url = wechat_id = wechat_secret = None
    photo_mode, reference, digests = "off", None, ()
    if pilot:
        if demo or identity != "school-roster" or not value("DATA_DIR", "").strip():
            raise ValueError("试点须独立 DATA_DIR 和 PILOT_IDENTITY_SOURCE=school-roster，不能混用演示模式")
        pilot_origin = normalize_material_origin(value("PILOT_ORIGIN", ""))
        # A local synthetic preview has no public certificate. Keep HTTPS
        # mandatory for school data, legacy deployments and every other host.
        local_preview = (access_mode == "rehearsal" and host == "127.0.0.1"
                         and urlsplit(pilot_origin).hostname == "127.0.0.1")
        if not pilot_origin.startswith("https://") and not local_preview:
            raise ValueError("PILOT_ORIGIN 必须是 HTTPS 来源")
        if access_mode == "rehearsal" and (
            urlsplit(pilot_origin).hostname not in {"127.0.0.1", "::1", "localhost", "pilot.test"}
            or host not in {"127.0.0.1", "::1", "localhost"} or source.get("TRUST_PROXY") == "1"
        ):
            raise ValueError("PILOT_ACCESS_MODE=rehearsal 仅限本机回环，不可通过代理提供服务")
        if data == Path("data").resolve() or any(data.is_relative_to(p.resolve()) for p in [Path("public"), Path("dist"), *([static] if static else [])]):
            raise ValueError("试点须使用独立的非公开 DATA_DIR")
        database_url = value("PILOT_DATABASE_URL", "").strip() or None
        storage = value("PILOT_STORAGE", "postgresql")
        if storage == "postgresql":
            from psycopg import Error
            from psycopg.conninfo import conninfo_to_dict
            try:
                if not database_url or not database_url.startswith(("postgresql://", "postgres://")):
                    raise ValueError()
                if not conninfo_to_dict(database_url).get("dbname"):
                    raise ValueError()
            except (Error, ValueError):
                raise ValueError("PILOT_DATABASE_URL 须指定独立的 PostgreSQL 数据库") from None
        elif storage != "sqlite-legacy" or database_url:
            raise ValueError("PILOT_STORAGE 与 PILOT_DATABASE_URL 配置不一致")
        wechat_id = value("WECHAT_APP_ID", "").strip() or None
        wechat_secret = value("WECHAT_APP_SECRET", "").strip() or None
        if wechat_id or wechat_secret:
            if not (wechat_id and wechat_secret and database_url and access_mode == "school"):
                raise ValueError("微信登录需要 school 模式、PostgreSQL 和完整的 WECHAT_APP_ID / WECHAT_APP_SECRET")
            hostname = urlsplit(pilot_origin).hostname
            try:
                ipaddress.ip_address(hostname)
            except ValueError:
                if not hostname or "." not in hostname or hostname.endswith(".localhost"):
                    raise ValueError("微信登录需要已登记的 HTTPS 回调域名") from None
            else:
                raise ValueError("微信登录需要已登记的 HTTPS 回调域名")
        reference = value("PILOT_APPROVAL_REF", "").strip() or None
        requested = value("PILOT_MATERIAL_MODE", "off")
        if requested not in ("off", "synthetic", "approved-photo"):
            raise ValueError("PILOT_MATERIAL_MODE 无效")
        if reference and requested != "off":
            if requested == "approved-photo":
                digests = tuple(v.strip().lower() for v in value("PILOT_PHOTO_DIGESTS", "").split(",") if v.strip())
                if any(not re.fullmatch(r"[0-9a-f]{64}", d) for d in digests):
                    raise ValueError("PILOT_PHOTO_DIGESTS 无效")
            if requested == "synthetic" or digests:
                photo_mode = requested
    elif (data / "pilot.sqlite3").exists() or (static and (static / "pilot.json").is_file()):
        raise ValueError("禁止使用演示服务打开试点目录或构建")
    restricted = demo or pilot
    origin = "http://localhost:5273" if mode == "development" and not restricted else None
    if not restricted and source.get("MATERIAL_ORIGIN") is not None:
        origin = normalize_material_origin(source["MATERIAL_ORIGIN"])
    return Settings(
        pilot_origin=pilot_origin, pilot_identity_source=identity if pilot else None,
        pilot_access_mode=access_mode, pilot_database_url=database_url,
        wechat_app_id=wechat_id, wechat_app_secret=wechat_secret,
        pilot_session_minutes=integer("PILOT_SESSION_MINUTES", 60, 1, 480),
        pilot_invite_minutes=integer("PILOT_INVITE_MINUTES", 15, 1, 60),
        pilot_registration_days=integer("PILOT_REGISTRATION_DAYS", 365, 1, 365),
        pilot_material_mode=photo_mode, pilot_approval_ref=reference, pilot_photo_digests=digests,
        profile=profile, pilot_summary_days=summary_days, pilot_review_days=review_days,
        pilot_backup_days=integer("PILOT_BACKUP_DAYS", 7, 1, 365),
        mode=mode, port=integer("PORT", 3001, 0, 65535), host=host,
        upstream=upstream, api_key=None if restricted else value("SILICONFLOW_API_KEY", "").strip() or None,
        tts_api_key=None if restricted else value("SILICONFLOW_TTS_API_KEY", "").strip() or None,
        static_dir=str(static) if static else None,
        data_dir=str(data),
        skills_dir=str(Path(value("SKILLS_DIR", "skills")).resolve()),
        tutor_model=tutor, judge_model=judge, material_tutor_model=material_tutor,
        tutor_fallback_models=fallback_models("TUTOR_FALLBACK_MODELS", tutor, [DEFAULT_JUDGE_MODEL, DEFAULT_TUTOR_MODEL]),
        judge_fallback_models=fallback_models("JUDGE_FALLBACK_MODELS", judge, []),
        material_tutor_fallback_models=fallback_models("MATERIAL_TUTOR_FALLBACK_MODELS", material_tutor, [DEFAULT_TUTOR_MODEL]),
        model_attempt_timeout_ms=integer("MODEL_ATTEMPT_TIMEOUT_MS", DEFAULT_MODEL_ATTEMPT_TIMEOUT_MS, 250, 20000),
        session_cap_minutes=integer("SESSION_CAP_MINUTES", 20, 1),
        retention_days=integer("SESSION_RETENTION_DAYS", 30, 1 if pilot else 0, 3650 if pilot else MAX_SAFE_INTEGER), max_turns=integer("MAX_TURNS", 60, 1),
        trust_proxy=source.get("TRUST_PROXY") == "1", turn_timeout_ms=integer("TURN_TIMEOUT_MS", 30000, 2001, 40000),
        material_origin=origin, material_max_bytes=integer("MATERIAL_MAX_BYTES", 15 * 1024 * 1024, 1, 15 * 1024 * 1024),
        material_retention_days=integer("MATERIAL_RETENTION_DAYS", 7, 1, 30),
        allow_material_model=not restricted and source.get("MATERIAL_MODEL_ENABLED") == "1",
        allow_material_layout_model=not restricted and source.get("MATERIAL_LAYOUT_MODEL_ENABLED") == "1",
        tesseract_path=value("TESSERACT_PATH", "").strip() or "tesseract",
    )


def get_server_settings() -> Settings:
    """SQLite is available to the offline recovery tools and test fixtures only."""
    settings = get_settings()
    if settings.profile == "pilot" and not settings.pilot_database_url:
        raise ValueError("Pilot 服务需要 PILOT_DATABASE_URL，旧 SQLite 仅供离线维护和测试")
    return settings

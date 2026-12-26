"""Document service settings. Configuration only from environment variables; no secrets in code."""
import os
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent

DEV_SECRET_KEY = "dev-only-not-secret"  # noqa: S105 — development default, refused below when REQUIRE_SECRET_KEY=true
SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", DEV_SECRET_KEY)
DEBUG = os.environ.get("DJANGO_DEBUG", "false").lower() == "true"
ALLOWED_HOSTS = os.environ.get("ALLOWED_HOSTS", "*").split(",")

if not DEBUG and SECRET_KEY == DEV_SECRET_KEY and os.environ.get("REQUIRE_SECRET_KEY") == "true":
    raise RuntimeError("Set DJANGO_SECRET_KEY in production")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.auth",
    "rest_framework",
    "documents",
    "partners",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
]

ROOT_URLCONF = "documentsvc.urls"
WSGI_APPLICATION = "documentsvc.wsgi.application"



def postgres(name: str, before: str = "POSTGRES_") -> dict:
    """One database. The partners' own (PARTNERS_POSTGRES_…) may be on another server with another login; what is not set is
    the same as for the documents."""
    def of(key: str, default: str) -> str:
        return os.environ.get(f"{before}{key}") or os.environ.get(f"POSTGRES_{key}") or default

    return {"ENGINE": "django.db.backends.postgresql", "HOST": of("HOST", ""), "PORT": of("PORT", "5432"),
            "NAME": os.environ.get(f"{before}DB") or name, "USER": of("USER", "pi"), "PASSWORD": of("PASSWORD", ""),
            # Connections are kept and shared by the threads of one process; a request waits at most 5 s for a free one.
            "OPTIONS": {"pool": {"min_size": 1, "max_size": int(os.environ.get("DB_POOL_MAX", "5")), "timeout": 5}}}


# Vendors' records are kept apart from the customers' documents (ADR-005): partners/router.py sends each to its own.
if os.environ.get("POSTGRES_HOST"):
    DATABASES = {"default": postgres("documents"), "partners": postgres("partners", "PARTNERS_POSTGRES_")}
else:
    DATABASES = {name: {"ENGINE": "django.db.backends.sqlite3", "NAME": BASE_DIR / file} for name, file in (("default", "dev.sqlite3"), ("partners", "partners.sqlite3"))}
DATABASE_ROUTERS = ["partners.router.PartnersRouter"]

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"
USE_TZ = True
TIME_ZONE = "UTC"

REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": [],
    "DEFAULT_PERMISSION_CLASSES": [],
    "UNAUTHENTICATED_USER": None,
    "EXCEPTION_HANDLER": "documents.problems.problem_exception_handler",
}

LOGGING = {
    "version": 1,
    "handlers": {"console": {"class": "logging.StreamHandler"}},
    "root": {"handlers": ["console"], "level": "INFO"},
}

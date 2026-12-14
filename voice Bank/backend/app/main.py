"""AI Voice Banking - FastAPI application.

Run from the backend folder:   uvicorn app.main:app --reload --port 5000
Open:                          http://localhost:5000        (API docs: /docs)
"""
import contextlib
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from . import errors
from .config import settings
from .db import connect
from .routers import accounts, admin, auth, face, loans, savings, tts, tx
from .schema import ensure_schema


@contextlib.asynccontextmanager
async def lifespan(_: FastAPI):
    if settings.is_production and settings.production_problems():
        raise RuntimeError("Refusing to start in production: " + "; ".join(settings.production_problems()))
    conn = connect()
    try:
        for note in ensure_schema(conn):
            print("[startup] NOTE:", note)
    finally:
        conn.close()
    if not settings.admin_token:
        print("[startup] ADMIN_TOKEN is not set - the admin panel is disabled until you set it in backend/.env")
    yield


CSP = (
    "default-src 'self'; script-src 'self'; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data:; media-src 'self' blob: data:; connect-src 'self' blob:; "
    "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
)

_docs = {"docs_url": None, "redoc_url": None, "openapi_url": None} if settings.is_production else {}
app = FastAPI(title="AI Voice Banking", version="2.0.0", lifespan=lifespan, **_docs)
errors.install(app)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in settings.cors_origins.split(",") if o.strip()],
    allow_methods=["GET", "POST", "PUT", "DELETE"],
    allow_headers=["Authorization", "Content-Type", "X-Admin-Token"],
)


@app.middleware("http")
async def security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    response.headers.setdefault("Permissions-Policy", "microphone=(self), camera=(self)")
    response.headers.setdefault("X-Frame-Options", "DENY")
    if request.url.path not in ("/docs", "/redoc"):          # the dev-only docs pages load from a CDN
        response.headers.setdefault("Content-Security-Policy", CSP)
    if settings.is_production:
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    if request.url.path.startswith("/api"):
        response.headers.setdefault("Cache-Control", "no-store")
    return response


@app.get("/api/health", tags=["health"])
def health():
    conn = connect()
    try:
        conn.execute("SELECT 1 FROM accounts LIMIT 1")
        return {"status": "ok", "db": "ok"}
    finally:
        conn.close()


for r in (auth.router, face.router, accounts.router, tx.router, loans.router, savings.router, admin.router, tts.router):
    app.include_router(r)

# Only the web/ folder is served - never bank.db, .env or the source code.
_web = Path(settings.web_dir)
if _web.is_dir():
    app.mount("/", StaticFiles(directory=str(_web), html=True), name="web")

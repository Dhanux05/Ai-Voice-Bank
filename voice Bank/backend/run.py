"""Alternative to the uvicorn command:  python run.py

Development: localhost with auto-reload. Production (APP_ENV=production): all interfaces, no reload.
"""
import os

import uvicorn

from app.config import settings

if __name__ == "__main__":
    prod = settings.is_production
    uvicorn.run(
        "app.main:app",
        host="0.0.0.0" if prod else "127.0.0.1",
        port=int(os.environ.get("PORT", settings.port)),
        reload=not prod,
    )

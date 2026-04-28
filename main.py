"""
Apollo Mission Control — FastAPI entry point.

Serves:
  - React UI at http://localhost:8000 (static files from frontend/dist/)
  - API at http://localhost:8000/api/*

Run with: make run-server
"""

from pathlib import Path
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware

from api.routes import router


FRONTEND_DIST = Path(__file__).parent / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    """Startup and shutdown events."""
    print("Apollo Mission Control starting...")
    print(f"UI:  http://localhost:8000")
    print(f"API: http://localhost:8000/api")
    print(f"Run 'make run-worker' in another terminal to start the Temporal worker")
    yield
    print("Apollo Mission Control shutting down...")


app = FastAPI(
    title="Apollo Mission Control",
    description="Multi-agent orchestration system",
    version="0.1.0",
    lifespan=lifespan,
)

# Allow local dev from different ports (React dev server)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000", "http://localhost:5173", "http://localhost:8000"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# API routes
app.include_router(router)

# Serve React UI static files if built
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{full_path:path}")
    async def serve_ui(full_path: str):
        """Serve React UI — all non-API routes go to index.html."""
        index = FRONTEND_DIST / "index.html"
        if index.exists():
            return FileResponse(index)
        return {"message": "Frontend not built. Run: cd frontend && npm install && npm run build"}
else:
    @app.get("/")
    async def root():
        return {
            "message": "Apollo Mission Control API is running.",
            "note": "Frontend not yet built. See README for build instructions.",
            "api_docs": "http://localhost:8000/docs",
        }

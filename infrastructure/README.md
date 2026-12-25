# Infrastructure (structure prepared, NOT verified)

Planned five-container deployment for the SmartOCR thesis project:

1. **Nginx** — reverse proxy / TLS termination
2. **Next.js** — the `frontend/` application
3. **FastAPI** — the HTTP API (`backend/app/`)
4. **OCR Worker** — separate background process (`backend/worker/`)
5. **PostgreSQL** — shared database

External services (not part of Compose): **Cloudflare R2** (private document
storage), **Vast.ai GPU inference** (vLLM-served dots.ocr), and an **OIDC
identity provider** (selection pending).

**Status: Proposed.** No Compose file, Dockerfile or Nginx config is committed
yet. When templates are added they must be labeled as development-only or
verified runnable — do not claim production readiness while backend code and
deployment have not been verified. Tracked in issues **#36** and **#57**.

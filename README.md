# ArogyaMitra — AI Fitness, Nutrition & Health Coaching Platform

ArogyaMitra is a full-stack AI-powered fitness, Indian & regional nutrition, posture-tracking, and wellness coaching platform built with **React + Vite + Tailwind CSS**, **FastAPI + SQLAlchemy (SQLite WAL)**, **Groq Cloud AI / Whisper / Vision**, **Hugging Face Sentence Transformers + ChromaDB RAG**, **MediaPipe Pose**, **MLflow**, and **Prometheus + Grafana** monitoring.

**Production Deployment Architecture:**
- **Frontend:** **Vercel** (React + Vite static SPA built from `frontend/`, configured via `frontend/vercel.json`)
- **Backend:** **Render** (FastAPI + Gunicorn/Uvicorn Python Web Service built from `backend/`, configured via `render.yaml` / `backend/render.yaml`)

---
## Development Link
https://frontend-seven-alpha-zayhn5z3wf.vercel.app/

---
## Architecture Overview

- **Frontend (`frontend/`)**: React + Vite + Tailwind CSS SPA with email/password JWT authentication, MediaPipe Pose real-time exercise form analyzer, live Web Speech API + Whisper voice logging, barcode scanner (`@zxing/browser`), camera/photo nutrition scanner, `219` Indian & regional WebP food items, and `35` WebP exercise items.
- **Backend (`backend/`)**: FastAPI REST API (`/api/v1`), SQLite WAL-mode database (`NullPool`), ChromaDB vector store (`sentence-transformers/all-MiniLM-L6-v2`), Groq LLM (`openai/gpt-oss-120b`), Groq Whisper (`whisper-large-v3-turbo`), Groq Vision (`qwen/qwen3.8-27b`), OpenFoodFacts lookup, Prometheus `/metrics` endpoint, and SMTP-backed password reset token service.
- **ML Fine-Tuning & Experiment Tracking (`backend/ml/`)**: Reproducible CPU-compatible contrastive fine-tuning pipeline for `sentence-transformers/all-MiniLM-L6-v2` on domain query-passage pairs with SQLite-backed MLflow tracking.
- **Monitoring & CI/CD**: Prometheus + Grafana configuration (`monitoring/`) and GitHub Actions test/build pipeline (`.github/workflows/ci.yml`).

---

## Authentication Architecture (Email & Password JWT Only)

ArogyaMitra uses pure **Email & Password authentication** powered by FastAPI + **bcrypt** (`rounds=10` for new hashes) + **HS256 JWT** tokens:

1. **Registration (`/api/v1/auth/register`)**:
   - Validates name, email format, and password policy (minimum 8 characters, at least one letter and one number, max 72 bytes).
   - Rejects duplicate emails (`409 Conflict`), hashes passwords with bcrypt, and assigns default role `user` server-side.
2. **Login (`/api/v1/auth/login`)**:
   - Verifies email + bcrypt hash and issues a signed JWT containing `sub`, `jti`, `iat`, `exp`, and `type="access"`.
3. **Logout (`/api/v1/auth/logout`)**:
   - Records `jti` in `revoked_tokens` server-side and clears frontend session state (`localStorage`) so subsequent API calls with that token return `401`.
4. **Password Management**:
   - **Change Password (`/change-password` -> `/api/v1/auth/change-password`)**: Verifies `current_password`, hashes new password, revokes prior token, and issues a fresh JWT.
   - **Forgot & Reset Password (`/forgot-password`, `/reset-password`)**: Creates expiring single-use tokens stored only as SHA-256 hashes (`password_reset_tokens`) and delivers reset links via SMTP when `SMTP_*` env vars are configured.

---

## Base AI/ML Models, Fine-Tuning & MLflow

| Purpose | Model | Provider / Runtime | Code Location |
|---|---|---|---|
| Coaching, Diet, Workout Plans, Voice NLU | `openai/gpt-oss-120b` (fallback `openai/gpt-oss-20b`) | Groq Cloud API | `backend/app/services/groq_service.py` |
| Food Image Scanner | `qwen/qwen3.8-27b` (optional Gemini `gemini-2.5-flash`) | Groq Vision API | `backend/app/services/food_intelligence_service.py` |
| Speech-to-Text | `whisper-large-v3-turbo` | Groq Whisper API | `backend/app/services/food_intelligence_service.py` |
| Semantic Embeddings (RAG) | `sentence-transformers/all-MiniLM-L6-v2` | Local HF + ChromaDB | `backend/app/services/embedding_service.py` |
| Live Exercise Posture Landmarks | MediaPipe Pose Landmarker | Client-side WASM | `frontend/src/utils/exerciseTracker.js` |

### Domain Embedding Fine-Tuning (`backend/ml/`)
- **Dataset (`backend/ml/prepare_dataset.py`)**: Builds grouped query-passage pairs from `foods.json` and `exercises.json` (`80/20` split, `seed=42`).
- **Training & MLflow Tracking (`backend/ml/train_embedding_finetune.py`)**: Runs contrastive training (`MultipleNegativesRankingLoss`), logs baseline vs. fine-tuned held-out metrics (`recall_at_1`, `recall_at_5`, `mrr`, `mean_positive_cosine`) and artifacts to SQLite-backed MLflow (`MLFLOW_TRACKING_URI=sqlite:///./mlflow.db`).

```bash
cd backend
.venv\Scripts\python.exe ml/train_embedding_finetune.py

# Start local MLflow tracking UI
.venv\Scripts\mlflow.exe ui --backend-store-uri sqlite:///./mlflow.db --host 127.0.0.1 --port 5000
```

---

## Local Development Setup

### 1. Backend (FastAPI)
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
source .venv/bin/activate

pip install --index-url https://download.pytorch.org/whl/cpu torch
pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env: set GROQ_API_KEY, GROQ_VISION_MODEL=qwen/qwen3.8-27b, a strong JWT_SECRET_KEY, and optional SMTP_* keys

uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```
- Swagger UI: `http://localhost:8000/docs`
- Health Check: `http://localhost:8000/api/v1/health`
- Prometheus Metrics: `http://localhost:8000/metrics`

### 2. Frontend (React + Vite)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev -- --host 127.0.0.1 --port 5173
```

---

## Free Production Deployment: Render (Backend) + Vercel (Frontend)

### Step 1: Deploy Backend on Render (Free Tier)
A free-tier Blueprint is provided in [`render.yaml`](render.yaml) and [`backend/render.yaml`](backend/render.yaml) (`plan: free`, no paid disk).

> **Important Ephemeral Storage Warning:** On Render's **Free** Web Service tier, local filesystem storage is **ephemeral** (persistent disks are paid add-ons and are omitted). SQLite (`/tmp/arogyamitra.db`), ChromaDB (`/tmp/vector_store_data`), and MLflow (`/tmp/mlflow.db`) will reset whenever the free service sleeps due to inactivity, restarts, or redeploys. Reference food/exercise catalogs and ChromaDB RAG knowledge automatically re-seed on cold startup, while user accounts and logs are temporary across restarts unless an external database is added later.

1. Create a new **Free Web Service** (or Blueprint) in the Render Dashboard pointing to this GitHub repository with Root Directory `backend`.
2. Python Version: Pinned to `3.12.11` via `.python-version` (`backend/.python-version`) and `PYTHON_VERSION=3.12.11` in `render.yaml` to avoid Python 3.14 wheel/compatibility issues.
3. Build Command:
   ```bash
   pip install --index-url https://download.pytorch.org/whl/cpu torch && pip install -r requirements.txt
   ```
4. Start Command (binds to `0.0.0.0:$PORT` with 1 worker via both CLI flag and `backend/gunicorn.conf.py` to stay safe under Render Free's 512 MB RAM ceiling; if upgrading an existing service, verify Render Dashboard **Settings -> Build & Deploy -> Start Command** does not override this with `--workers 2`):
   ```bash
   gunicorn app.main:app -c gunicorn.conf.py -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:$PORT --workers 1 --timeout 120
   ```
5. Health Check Path: `/api/v1/health`
6. Configure Environment Variables in Render Dashboard (never commit secrets to Git; if upgrading an existing service, verify `DATABASE_URL` and `VECTOR_STORE_DIR` are updated from `/var/data` to `/tmp`):
   - `PYTHON_VERSION=3.12.11`
   - `ENVIRONMENT=production`
   - `WEB_CONCURRENCY=1`
   - `GROQ_API_KEY=<your-groq-api-key>`
   - `GROQ_MODEL=openai/gpt-oss-120b`
   - `GROQ_WHISPER_MODEL=whisper-large-v3-turbo`
   - `GROQ_VISION_MODEL=qwen/qwen3.8-27b`
   - `JWT_SECRET_KEY=<generated-high-entropy-secret>`
   - `DATABASE_URL=sqlite:////tmp/arogyamitra.db`
   - `VECTOR_STORE_DIR=/tmp/vector_store_data`
   - `VECTOR_STORE=chromadb`
   - `MLFLOW_TRACKING_URI=sqlite:////tmp/mlflow.db`
   - `FRONTEND_URL=https://<your-vercel-app>.vercel.app`
   - `CORS_ORIGINS=https://<your-vercel-app>.vercel.app`
   - Optional `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM_EMAIL`, `SMTP_USE_TLS` for forgot-password emails.

### Step 2: Deploy Frontend on Vercel
[`frontend/vercel.json`](frontend/vercel.json) configures Vite builds (`dist/`) and React Router SPA rewrites.

1. Import the repository in the Vercel Dashboard with **Root Directory** set to `frontend` (Framework Preset: **Vite**).
2. Add Environment Variable in Vercel Project Settings:
   - `VITE_API_BASE_URL=https://<your-render-backend>.onrender.com/api/v1`
3. Deploy and copy your Vercel URL (e.g., `https://arogyamitra.vercel.app`) back into Render's `FRONTEND_URL` and `CORS_ORIGINS` environment variables, then redeploy Render.

---

## Monitoring (Prometheus & Grafana) & CI

- **Prometheus `/metrics`**: FastAPI exposes HTTP request counts, request duration histograms, 4xx/5xx error counters, and `arogyamitra_app_up` cleanly at `/metrics` without PII or credentials.
- **Prometheus & Grafana Config (`monitoring/`)**: Standalone `prometheus.yml` scrape config and pre-built Grafana overview dashboard (`monitoring/grafana/dashboards/arogyamitra-overview.json`) for local or external Prometheus/Grafana instances.
- **GitHub Actions (`.github/workflows/ci.yml`)**: Automatically validates Python syntax, runs `pytest -v`, runs `npm test`, and builds the Vite frontend bundle (`npm run build`).

---

## Testing

```bash
# Backend regression tests
cd backend
.venv\Scripts\pytest.exe -v

# Frontend unit tests & build
cd frontend
npm test
npm run build
```

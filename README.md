# ArogyaMitra — AI Fitness, Nutrition & Health Coaching Platform

ArogyaMitra is a full-stack AI-powered fitness, Indian & regional nutrition, posture-tracking, and wellness coaching platform built with **React + Vite + Tailwind CSS**, **FastAPI + SQLAlchemy (SQLite)**, **Groq Cloud AI / Whisper / Vision**, **Hugging Face Sentence Transformers + ChromaDB RAG**, **MediaPipe Pose**, **MLflow**, **Docker**, and **Prometheus + Grafana**.

---

## Architecture Overview

- **Frontend (`frontend/`)**: React + Vite + Tailwind CSS SPA with email/password JWT authentication, MediaPipe Pose real-time exercise form analyzer, live Web Speech API + Whisper voice logging, barcode scanner (`@zxing/browser`), camera/photo nutrition scanner, `219` Indian & regional WebP food items, and `35` WebP exercise items.
- **Backend (`backend/`)**: FastAPI REST API (`/api/v1`), SQLite database with non-destructive migrations, ChromaDB vector store (`sentence-transformers/all-MiniLM-L6-v2`), Groq LLM (`openai/gpt-oss-120b`), Groq Whisper (`whisper-large-v3-turbo`), Groq Vision (`qwen/qwen3.8-27b`), OpenFoodFacts product lookup, Prometheus `/metrics` endpoint, and SMTP-backed password reset token service.
- **ML Fine-Tuning & Experiment Tracking (`backend/ml/`)**: Reproducible CPU-compatible contrastive fine-tuning pipeline for `sentence-transformers/all-MiniLM-L6-v2` on domain query-passage pairs with MLflow tracking.
- **Infrastructure & Observability**: Dockerfiles, `docker-compose.yml`, Prometheus + Grafana dashboards (`monitoring/`), GitHub Actions CI/CD (`.github/workflows/`), and Google Cloud Run templates (`deploy/cloudrun/`).

---

## Authentication Architecture (Email & Password JWT Only)

ArogyaMitra uses pure **Email & Password authentication** powered by FastAPI + **bcrypt** (`rounds=12`) + **HS256 JWT** tokens:

1. **Registration (`/api/v1/auth/register`)**:
   - Validates name, email format, and password policy (minimum 8 characters, at least one letter and one number, max 72 bytes).
   - Rejects duplicate emails with HTTP `409 Conflict`, hashes passwords with bcrypt, and assigns the server-controlled default role (`user`).
2. **Login (`/api/v1/auth/login`)**:
   - Verifies email + bcrypt hash, issues a signed JWT containing `sub`, `jti`, `iat`, `exp`, and `type="access"`.
   - Frontend stores the token in `localStorage` and validates `/auth/me` across browser refreshes.
3. **Logout (`/api/v1/auth/logout`)**:
   - Revokes the JWT's unique `jti` in the `revoked_tokens` table server-side and clears client session state so subsequent requests using that token fail with HTTP `401`.
4. **Password Management**:
   - **Change Password (`/change-password` -> `/api/v1/auth/change-password`)**: Requires valid JWT, verifies `current_password`, hashes the new password with bcrypt, revokes the previous token, and returns a fresh JWT.
   - **Forgot & Reset Password (`/forgot-password`, `/reset-password` -> `/api/v1/auth/forgot-password`, `/api/v1/auth/reset-password`)**: Generates cryptographically random single-use expiring tokens stored **only as SHA-256 digests** (`password_reset_tokens`) without logging plain tokens or exposing reset links in API responses.
   - **SMTP Email Delivery**: Sends reset links when `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, and `SMTP_FROM_EMAIL` are configured in `.env`. Without SMTP configured, tokens are still created safely and the UI informs the user that SMTP email delivery is not configured yet.

---

## Base AI/ML Models & Fine-Tuning + MLflow

### Implemented Base Models
| Purpose | Model | Provider / Runtime | Code Location |
|---|---|---|---|
| Coaching, Diet, Workout Plans, Voice NLU | `openai/gpt-oss-120b` (fallback `openai/gpt-oss-20b`) | Groq Cloud API | `backend/app/services/groq_service.py` |
| Food Image Scanner | `qwen/qwen3.8-27b` (optional Gemini `gemini-2.5-flash`) | Groq Vision API | `backend/app/services/food_intelligence_service.py` |
| Speech-to-Text | `whisper-large-v3-turbo` | Groq Whisper API | `backend/app/services/food_intelligence_service.py` |
| Semantic Embeddings (RAG) | `sentence-transformers/all-MiniLM-L6-v2` | Local Hugging Face + ChromaDB | `backend/app/services/embedding_service.py` |
| Live Exercise Posture Landmarks | MediaPipe Pose Landmarker | Client-side WebAssembly/GPU | `frontend/src/utils/exerciseTracker.js` |

### Domain Embedding Fine-Tuning (`backend/ml/`)
Prompting and RAG are **not** model fine-tuning. ArogyaMitra includes a separate, reproducible CPU-friendly contrastive fine-tuning pipeline (`MultipleNegativesRankingLoss`) for `sentence-transformers/all-MiniLM-L6-v2`:
- **Dataset (`backend/ml/prepare_dataset.py`)**: Builds query-passage pairs directly from `backend/app/data/food_data/foods.json` and `backend/app/data/exercise_data/exercises.json`, split deterministically (`80/20`, `seed=42`) grouped by item ID to prevent leakage.
- **Training & Evaluation (`backend/ml/train_embedding_finetune.py`)**: Computes baseline vs. fine-tuned held-out retrieval metrics (`recall_at_1`, `recall_at_5`, `mrr`, `mean_positive_cosine`), saves checkpoints under `backend/ml/artifacts/all-minilm-arogyamitra-v1/`, and logs params, metrics, and artifacts to **MLflow**. Production RAG continues using the tested base model unless explicitly promoted.

#### Running Fine-Tuning & MLflow Tracking UI
```bash
cd backend
.venv\Scripts\python.exe ml/train_embedding_finetune.py

# Start local MLflow tracking UI
.venv\Scripts\mlflow.exe ui --backend-store-uri ./mlruns --host 127.0.0.1 --port 5000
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

pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env: set GROQ_API_KEY, GROQ_VISION_MODEL=qwen/qwen3.8-27b, JWT_SECRET_KEY, and optional SMTP_* keys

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

## Docker & Monitoring Stack (Prometheus + Grafana)

### Environment Setup
Ensure secrets stay in runtime `.env` / host environment variables (never baked into Docker images):
- `GROQ_API_KEY`, `JWT_SECRET_KEY`, optional `SMTP_*`
- Grafana credentials (`GRAFANA_ADMIN_USER`, `GRAFANA_ADMIN_PASSWORD`)

### Run Full Stack via Docker Compose
```bash
docker compose build
docker compose up -d
```
- Frontend: `http://localhost:3000`
- Backend API: `http://localhost:8000`
- Prometheus: `http://localhost:9090` (scrapes `backend:8000/metrics`)
- Grafana: `http://localhost:3001` (pre-provisioned **ArogyaMitra API & Runtime Overview** dashboard covering request rate, P95 latency, HTTP 4xx/5xx error rate, backend health, CPU, and memory without exposing PII, passwords, or JWTs)

---

## CI/CD & Google Cloud Run Deployment Preparation

### GitHub Actions (`.github/workflows/`)
- **`ci.yml`**: Runs backend Python compile check + `pytest -v`, frontend `npm test` + `npm run build`, `docker compose config -q`, and Docker image builds on push/PR.
- **`deploy-cloudrun.yml`**: Manual `workflow_dispatch` Cloud Run deployment pipeline using Workload Identity Federation + GitHub Secrets (`GCP_PROJECT_ID`, `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, `CLOUD_RUN_CORS_ORIGINS`, `CLOUD_RUN_FRONTEND_URL`, `CLOUD_RUN_BACKEND_API_URL`).

### Google Cloud Run (`deploy/cloudrun/`)
- Backend listens dynamically on `${PORT}` (`gunicorn` + `UvicornWorker`), defines startup/liveness probes on `/api/v1/health`, enforces strict `CORS_ORIGINS`, and binds sensitive keys (`GROQ_API_KEY`, `JWT_SECRET_KEY`, `SMTP_PASSWORD`) via **Google Cloud Secret Manager** in `deploy/cloudrun/backend-service.yaml`.
- Frontend can be hosted either via the Nginx static Cloud Run container (`frontend/Dockerfile` built with `--build-arg VITE_API_BASE_URL=https://<backend-url>/api/v1`) or Cloud Storage + Cloud CDN.
- Before deploying, replace `PROJECT_ID` and domain placeholders in `deploy/cloudrun/backend-service.yaml` and configure Secret Manager secrets.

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

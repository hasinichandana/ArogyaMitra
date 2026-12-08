# ArogyaMitra Backend

FastAPI backend for the ArogyaMitra AI-Powered Fitness, Nutrition, RAG Coaching, and Progress Tracking platform.

## Local Setup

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
# Edit .env and set GROQ_API_KEY, GROQ_VISION_MODEL=qwen/qwen3.8-27b, and a strong JWT_SECRET_KEY

uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

- Swagger UI: `http://localhost:8000/docs`
- Health Check: `http://localhost:8000/api/v1/health`
- Prometheus Metrics: `http://localhost:8000/metrics`

## Tests

```bash
cd backend
pytest -v
```

## Render Free-Tier Production Deployment

- See root `render.yaml` and `backend/render.yaml` (`plan: free`).
- On Render's Free tier, persistent disks are not attached; SQLite (`sqlite:////tmp/arogyamitra.db`), ChromaDB (`/tmp/vector_store_data`), and MLflow (`sqlite:////tmp/mlflow.db`) use the ephemeral `/tmp` filesystem and reset on instance sleep, restart, or redeploy (reference datasets and RAG knowledge re-seed automatically on startup).
- Set secrets (`GROQ_API_KEY`, `JWT_SECRET_KEY`, `FRONTEND_URL`, `CORS_ORIGINS`, and optional `SMTP_*`) directly in the Render Dashboard.

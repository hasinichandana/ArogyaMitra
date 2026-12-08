# ArogyaMitra Backend

AI-Powered Fitness, Nutrition, RAG Coaching, and Progress Tracking Backend built with **FastAPI**, **SQLAlchemy (SQLite3)**, **Groq Cloud API**, **Hugging Face Sentence Transformers**, **FAISS**, and **ChromaDB**.

## Features

- **JWT Authentication**: Registration, login, token-revoking logout, and isolated user data access.
- **User Fitness Profile**: Biometrics, fitness goals, equipment, dietary preferences, and budget.
- **AI Workout Planner**: Structured multi-day workout generation via Groq with full CRUD & completion logging.
- **Workout Scheduling**: Calendar scheduling with status tracking and reminders.
- **AI Budget Diet Planner & Food Catalog**: Personalized budget-aware meal plans + nutrition search.
- **AI Mess Assistant**: Grounded meal recommendations strictly selected from the available mess menu catalog.
- **Progress Analytics & AI Reports**: Weight logs, workout completion stats, exercise rep/angle sessions, and motivational AI reports.
- **AI Fitness Mentor + RAG**: Conversational coaching backed by Hugging Face embeddings (`all-MiniLM-L6-v2`) and FAISS (or ChromaDB).

## Local Setup

1. Navigate to `backend/`:
   ```bash
   cd backend
   ```
2. Create and activate a virtual environment:
   ```bash
   python -m venv .venv
   # Windows PowerShell:
   .venv\Scripts\Activate.ps1
   # Linux/macOS:
   source .venv/bin/activate
   ```
3. Install dependencies:
   ```bash
   pip install -r requirements.txt
   ```
4. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set `GROQ_API_KEY` and a strong `JWT_SECRET_KEY`.
5. (Optional) Pre-build the RAG fitness knowledge index:
   ```bash
   python scripts/index_knowledge.py --rebuild
   ```
6. Run the development server:
   ```bash
   uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
   ```
   Swagger UI is available at `http://localhost:8000/docs` and ReDoc at `http://localhost:8000/redoc`.

## Running Tests

```bash
cd backend
pytest -v
```

## Render Deployment

1. Push the repository to GitHub (`.env` and local `.db` files are ignored by `.gitignore`).
2. Create a new **Web Service** on Render pointing to `backend/` (or use the included `backend/render.yaml` Blueprint).
3. Attach a **Persistent Disk** mounted at `/var/data` so SQLite (`sqlite:////var/data/arogyamitra.db`) and vector indexes persist across deploys.
4. Set required environment variables in Render:
   - `GROQ_API_KEY`
   - `GROQ_MODEL=openai/gpt-oss-120b`
   - `JWT_SECRET_KEY`
   - `ENVIRONMENT=production`
   - `DATABASE_URL=sqlite:////var/data/arogyamitra.db`
   - `VECTOR_STORE_DIR=/var/data/vector_store_data`
   - `FRONTEND_URL=https://your-vercel-app.vercel.app`
   - `CORS_ORIGINS=https://your-vercel-app.vercel.app,http://localhost:5173`
5. Start Command:
   ```bash
   gunicorn app.main:app -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:$PORT
   ```

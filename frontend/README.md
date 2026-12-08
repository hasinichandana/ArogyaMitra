# ArogyaMitra Frontend

React + Vite + Tailwind CSS frontend for the **ArogyaMitra** AI-Powered Fitness and Health Coaching Platform.

## Prerequisites
- Node.js 18+ and npm
- Running ArogyaMitra FastAPI backend at `http://localhost:8000` (API prefix `/api/v1`)

## Setup & Run

```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

The Vite development server starts at `http://localhost:5173`.

## Production Build

```bash
npm run build
npm run preview
```

## Environment Variables
- `VITE_API_BASE_URL`: Backend REST API base URL (default: `http://localhost:8000/api/v1`)

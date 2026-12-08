# ArogyaMitra Frontend

React + Vite + Tailwind CSS SPA for **ArogyaMitra**.

## Local Setup & Run

```bash
cd frontend
npm install
cp .env.example .env
npm run dev -- --host 127.0.0.1 --port 5173
```

## Production Build & Tests

```bash
npm test
npm run build
```

## Vercel Deployment

- Set **Root Directory** to `frontend` in Vercel (`frontend/vercel.json` handles SPA client-side routing).
- Configure `VITE_API_BASE_URL` in Vercel Environment Variables to your deployed Render backend API URL (e.g. `https://<your-render-service>.onrender.com/api/v1`).
- Ensure your Render backend `CORS_ORIGINS` and `FRONTEND_URL` include your Vercel deployment URL.

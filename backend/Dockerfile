FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PORT=8000

WORKDIR /app

COPY requirements.txt .
RUN pip install --upgrade pip \
    && pip install --default-timeout=120 --index-url https://download.pytorch.org/whl/cpu torch \
    && pip install --default-timeout=120 -r requirements.txt

COPY app ./app
COPY ml ./ml
COPY scripts ./scripts

RUN mkdir -p /var/data /app/ml/artifacts /app/ml/data \
    && useradd --create-home --shell /bin/bash appuser \
    && chown -R appuser:appuser /app /var/data

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
    CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8000\")}/api/v1/health', timeout=4)" || exit 1

CMD ["sh", "-c", "gunicorn app.main:app -k uvicorn.workers.UvicornWorker --bind 0.0.0.0:${PORT} --workers 2 --timeout 120"]

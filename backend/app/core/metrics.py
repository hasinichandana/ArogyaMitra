"""Prometheus instrumentation and /metrics endpoint without exposing PII or credentials."""

import time
from typing import Callable

from fastapi import APIRouter, Request, Response
from prometheus_client import (
    CONTENT_TYPE_LATEST,
    Counter,
    Gauge,
    Histogram,
    generate_latest,
)

HTTP_REQUESTS_TOTAL = Counter(
    "arogyamitra_http_requests_total",
    "Total HTTP requests processed by ArogyaMitra API",
    ["method", "path", "status_code"],
)

HTTP_REQUEST_DURATION_SECONDS = Histogram(
    "arogyamitra_http_request_duration_seconds",
    "HTTP request latency in seconds",
    ["method", "path"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0, 10.0),
)

HTTP_ERRORS_TOTAL = Counter(
    "arogyamitra_http_errors_total",
    "Total HTTP 4xx and 5xx responses",
    ["method", "path", "status_code"],
)

APP_HEALTH_STATUS = Gauge(
    "arogyamitra_app_up",
    "ArogyaMitra backend health state (1 = healthy)",
)
APP_HEALTH_STATUS.set(1)

metrics_router = APIRouter(tags=["Monitoring"])


def _normalize_route_path(request: Request) -> str:
    route = request.scope.get("route")
    if route is not None and getattr(route, "path", None):
        return str(route.path)
    return request.url.path


async def prometheus_metrics_middleware(request: Request, call_next: Callable):
    """Record request count, latency, and error metrics cleanly without query strings or payloads."""
    if request.url.path == "/metrics":
        return await call_next(request)

    start = time.perf_counter()
    status_code = 500
    try:
        response = await call_next(request)
        status_code = response.status_code
        return response
    finally:
        elapsed = time.perf_counter() - start
        path = _normalize_route_path(request)
        method = request.method
        code_str = str(status_code)
        HTTP_REQUESTS_TOTAL.labels(method=method, path=path, status_code=code_str).inc()
        HTTP_REQUEST_DURATION_SECONDS.labels(method=method, path=path).observe(elapsed)
        if status_code >= 400:
            HTTP_ERRORS_TOTAL.labels(method=method, path=path, status_code=code_str).inc()


@metrics_router.get("/metrics", include_in_schema=False)
def prometheus_metrics():
    """Expose Prometheus scrape metrics."""
    APP_HEALTH_STATUS.set(1)
    return Response(content=generate_latest(), media_type=CONTENT_TYPE_LATEST)

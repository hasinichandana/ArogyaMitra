"""Standardized API response formatting and exceptions."""

from typing import Any, Dict, Optional

from fastapi import status
from fastapi.responses import JSONResponse


def success_response(
    message: str,
    data: Any = None,
    status_code: int = status.HTTP_200_OK,
) -> JSONResponse:
    """Return a consistent JSON success response."""
    return JSONResponse(
        status_code=status_code,
        content={
            "success": True,
            "message": message,
            "data": data if data is not None else {},
        },
    )


def build_success_payload(message: str, data: Any = None) -> Dict[str, Any]:
    """Build a standardized success dict for route returns."""
    return {
        "success": True,
        "message": message,
        "data": data if data is not None else {},
    }


def error_response(
    message: str,
    errors: Optional[Dict[str, Any] | list[Any] | str] = None,
    status_code: int = status.HTTP_400_BAD_REQUEST,
) -> JSONResponse:
    """Return a consistent JSON error response."""
    normalized_errors: Dict[str, Any]
    if errors is None:
        normalized_errors = {}
    elif isinstance(errors, dict):
        normalized_errors = errors
    else:
        normalized_errors = {"detail": errors}

    return JSONResponse(
        status_code=status_code,
        content={
            "success": False,
            "message": message,
            "errors": normalized_errors,
        },
    )


class AppError(Exception):
    """Base application error carrying HTTP status code and structured errors."""

    def __init__(
        self,
        message: str,
        status_code: int = status.HTTP_400_BAD_REQUEST,
        errors: Optional[Dict[str, Any]] = None,
    ) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code
        self.errors = errors or {}

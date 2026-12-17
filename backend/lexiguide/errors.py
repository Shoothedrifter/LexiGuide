"""Errors whose status and public representation are stable across transports."""
from __future__ import annotations

from typing import Any


class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str,
                 current_version: int | None = None) -> None:
        super().__init__(message)
        self.status = status
        self.status_code = status
        self.code = code
        self.message = message
        self.current_version = current_version

    def body(self) -> dict[str, Any]:
        body: dict[str, Any] = {"error": {"code": self.code, "message": self.message}}
        if self.current_version is not None:
            body["currentVersion"] = self.current_version
        return body

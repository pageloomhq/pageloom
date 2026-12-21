from typing import Any, Dict, List, Optional


class PageloomError(Exception):
    """An answer other than 2xx. ``code`` is stable (such as ``DATA_INVALID``); messages may change.
    Quote ``request_id`` when you contact support."""

    def __init__(self, status: int, body: Any, request_id: Optional[str]) -> None:
        b: Dict[str, Any] = body if isinstance(body, dict) else {}
        message = b.get("message") if isinstance(b.get("message"), str) else f"HTTP {status}"
        super().__init__(message)
        self.status = status
        self.message = message
        self.code: str = b["code"] if isinstance(b.get("code"), str) else f"HTTP_{status}"
        self.request_id: Optional[str] = (
            b["requestId"] if isinstance(b.get("requestId"), str) else request_id
        )
        #: Every validation problem, when the request itself was refused.
        self.fields: List[Dict[str, Any]] = b["fields"] if isinstance(b.get("fields"), list) else []
        #: More about the error, such as ``errors`` for ``DATA_INVALID``.
        self.details: Dict[str, Any] = b["details"] if isinstance(b.get("details"), dict) else {}
        self.body = body


class PageloomConnectionError(Exception):
    """The request never got an answer: network failure or timeout, after the retries."""

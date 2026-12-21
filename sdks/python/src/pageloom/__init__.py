"""Python client for the Pageloom API (adr/0193). No dependencies beyond the standard library."""

from .client import Job, Pageloom, Pdf
from .errors import PageloomConnectionError, PageloomError
from .webhooks import WebhookSignatureError, verify_webhook

__all__ = [
    "Job",
    "Pageloom",
    "PageloomConnectionError",
    "PageloomError",
    "Pdf",
    "WebhookSignatureError",
    "verify_webhook",
]

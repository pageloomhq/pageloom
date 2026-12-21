import hashlib
import hmac
import json
import time
from typing import Any, Dict, List, Optional, Union


class WebhookSignatureError(Exception):
    """The signature did not match, or is too old."""


def verify_webhook(
    body: Union[str, bytes],
    header: Optional[str],
    secret: Union[str, List[str]],
    tolerance_seconds: int = 300,
    now: Optional[int] = None,
) -> Dict[str, Any]:
    """Checks the ``pageloom-signature`` header against the raw body and the endpoint's secret
    (``whsec_...``) and returns the parsed event. Pass the body exactly as it arrived. While a
    secret is being rotated, pass both secrets."""
    if not header:
        raise WebhookSignatureError("no pageloom-signature header")
    raw = body.encode("utf-8") if isinstance(body, str) else body
    timestamp: Optional[int] = None
    signatures: List[str] = []
    for part in header.split(","):
        key, _, value = part.strip().partition("=")
        if key == "t":
            try:
                timestamp = int(value)
            except ValueError:
                timestamp = None
        elif key == "v1" and value:
            signatures.append(value)
    if timestamp is None or not signatures:
        raise WebhookSignatureError("malformed pageloom-signature header")
    current = int(time.time()) if now is None else now
    if abs(current - timestamp) > tolerance_seconds:
        raise WebhookSignatureError("signature too old")
    signed = str(timestamp).encode("ascii") + b"." + raw
    for one in [secret] if isinstance(secret, str) else secret:
        expected = hmac.new(one.encode("utf-8"), signed, hashlib.sha256).hexdigest()
        if any(hmac.compare_digest(sig, expected) for sig in signatures):
            return json.loads(raw)
    raise WebhookSignatureError("signature does not match")

"""The Pageloom API client: the same calls, retries and errors as the TypeScript SDK (adr/0149)."""

import json
import random
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from dataclasses import dataclass, field
from typing import Any, Dict, List, Mapping, Optional, Tuple, Union

from .errors import PageloomConnectionError, PageloomError

RETRY_STATUS = {429, 502, 503, 504}
Json = Any


def _enc(value: str) -> str:
    return urllib.parse.quote(str(value), safe="")


@dataclass
class Pdf:
    """A PDF answer: its bytes, the file name the server gave and the render warnings."""

    bytes: bytes
    file_name: Optional[str]
    warnings: List[Dict[str, Any]] = field(default_factory=list)


Job = Dict[str, Any]


@dataclass
class _Answer:
    status: int
    headers: Mapping[str, str]
    body: bytes


def _file_name(disposition: Optional[str]) -> Optional[str]:
    if not disposition:
        return None
    start = disposition.find('filename="')
    if start < 0:
        return None
    end = disposition.find('"', start + 10)
    return disposition[start + 10 : end] if end > 0 else None


def _warnings(header: Optional[str]) -> List[Dict[str, Any]]:
    if not header:
        return []
    try:
        value = json.loads(urllib.parse.unquote(header))
    except ValueError:
        return []
    return value if isinstance(value, list) else []


class Pageloom:
    """The Pageloom API client.

    >>> pageloom = Pageloom(api_key=key, workspace_id=workspace, base_url="https://api.example.com")
    >>> pdf = pageloom.templates.generate(template_id, data={"number": "A-1"}, environment="production")
    """

    def __init__(
        self,
        api_key: str,
        workspace_id: str,
        base_url: str,
        max_retries: int = 2,
        timeout: float = 120.0,
    ) -> None:
        if not api_key:
            raise ValueError("Pageloom: api_key is required")
        if not workspace_id:
            raise ValueError("Pageloom: workspace_id is required")
        if not base_url:
            raise ValueError("Pageloom: base_url is required")
        self.api_key = api_key
        self.workspace_id = workspace_id
        self.base_url = base_url.rstrip("/")
        self.max_retries = max_retries
        self.timeout = timeout
        self.templates = Templates(self)
        self.html = Html(self)
        self.jobs = Jobs(self)
        self.assets = Assets(self)
        self.credits = Credits(self)

    def workspace_path(self, path: str) -> str:
        return f"/v1/workspaces/{_enc(self.workspace_id)}{path}"

    # -- transport -------------------------------------------------------------------------------

    def send(
        self,
        method: str,
        path: str,
        json_body: Json = None,
        query: Optional[Mapping[str, Any]] = None,
        form: Optional[Tuple[bytes, str]] = None,
        idempotency_key: Optional[str] = None,
    ) -> _Answer:
        """Sends a request and returns the answer when it is 2xx; raises PageloomError otherwise."""
        url = self.base_url + path
        if query:
            pairs = {k: str(v).lower() if isinstance(v, bool) else str(v) for k, v in query.items() if v is not None}
            if pairs:
                url += "?" + urllib.parse.urlencode(pairs)
        headers = {"authorization": f"Bearer {self.api_key}", "accept": "application/json"}
        data: Optional[bytes] = None
        if json_body is not None:
            headers["content-type"] = "application/json"
            data = json.dumps(json_body).encode("utf-8")
        elif form is not None:
            data, headers["content-type"] = form
        if method == "POST":
            headers["idempotency-key"] = idempotency_key or str(uuid.uuid4())
        # A POST retries safely under its Idempotency-Key; PUT and PATCH carry revisions.
        retries = 0 if method in ("PUT", "PATCH") else self.max_retries
        attempt = 0
        while True:
            request = urllib.request.Request(url, data=data, method=method, headers=headers)
            try:
                with urllib.request.urlopen(request, timeout=self.timeout) as response:
                    return _Answer(response.status, response.headers, response.read())
            except urllib.error.HTTPError as answer:
                body = answer.read()
                try:
                    parsed: Any = json.loads(body.decode("utf-8"))
                except ValueError:
                    parsed = body.decode("utf-8", "replace")
                busy = isinstance(parsed, dict) and parsed.get("code") == "IDEMPOTENCY_IN_PROGRESS"
                if (answer.code in RETRY_STATUS or busy) and attempt < retries:
                    time.sleep(self._backoff(attempt, answer.headers.get("retry-after")))
                    attempt += 1
                    continue
                raise PageloomError(answer.code, parsed, answer.headers.get("x-request-id")) from None
            except (urllib.error.URLError, TimeoutError, ConnectionError) as failure:
                if attempt >= retries:
                    raise PageloomConnectionError(f"{method} {path} failed: {failure}") from failure
                time.sleep(self._backoff(attempt, None))
                attempt += 1

    def call(self, method: str, path: str, **kwargs: Any) -> Json:
        """Sends a request and parses the JSON answer (None for 204)."""
        answer = self.send(method, path, **kwargs)
        if answer.status == 204 or not answer.body:
            return None
        return json.loads(answer.body.decode("utf-8"))

    def call_all(self, path: str, query: Optional[Mapping[str, Any]] = None) -> List[Any]:
        """Every page of a list that pages with X-Next-Cursor, as one list."""
        out: List[Any] = []
        cursor: Optional[str] = None
        while True:
            answer = self.send("GET", path, query={**(query or {}), "cursor": cursor})
            out.extend(json.loads(answer.body.decode("utf-8")))
            cursor = answer.headers.get("x-next-cursor")
            if not cursor:
                return out

    def pdf(self, answer: _Answer) -> Pdf:
        return Pdf(
            answer.body,
            _file_name(answer.headers.get("content-disposition")),
            _warnings(answer.headers.get("x-pageloom-warnings")),
        )

    @staticmethod
    def _backoff(attempt: int, retry_after: Optional[str]) -> float:
        try:
            seconds = float(retry_after) if retry_after is not None else -1.0
        except ValueError:
            seconds = -1.0
        if seconds >= 0:
            return min(seconds, 60.0)
        base = min(8.0, 0.5 * 2**attempt)
        return base / 2 + random.random() * (base / 2)


def _pin(version: Optional[int], environment: Optional[str]) -> Dict[str, Any]:
    if version is not None and environment is not None:
        raise ValueError("give version or environment, not both")
    out: Dict[str, Any] = {}
    if version is not None:
        out["version"] = version
    if environment is not None:
        out["environment"] = environment
    return out


def _multipart(file: bytes, file_name: str, fields: Mapping[str, str]) -> Tuple[bytes, str]:
    boundary = "pageloom-" + uuid.uuid4().hex
    parts: List[bytes] = []
    for name, value in fields.items():
        parts.append(
            f'--{boundary}\r\nContent-Disposition: form-data; name="{name}"\r\n\r\n{value}\r\n'.encode("utf-8")
        )
    safe = file_name.replace('"', "").replace("\r", "").replace("\n", "")
    parts.append(
        f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{safe}"\r\n'
        "Content-Type: application/octet-stream\r\n\r\n".encode("utf-8")
    )
    parts.append(file)
    parts.append(f"\r\n--{boundary}--\r\n".encode("ascii"))
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


class _Part:
    def __init__(self, client: Pageloom) -> None:
        self._client = client

    def _path(self, path: str) -> str:
        return self._client.workspace_path(path)


class Templates(_Part):
    def list(self, q: Optional[str] = None, folder: Optional[str] = None, tag: Optional[str] = None) -> Json:
        return self._client.call_all(self._path("/templates"), {"q": q, "folder": folder, "tag": tag})

    def get(self, template_id: str) -> Json:
        return self._client.call("GET", self._path(f"/templates/{_enc(template_id)}"))

    def create(self, name: str, template: Json = None, starter: Optional[str] = None) -> Json:
        body: Dict[str, Any] = {"name": name}
        if template is not None:
            body["template"] = template
        if starter is not None:
            body["starter"] = starter
        return self._client.call("POST", self._path("/templates"), json_body=body)

    def save_draft(self, template_id: str, template: Json, revision: int) -> Json:
        return self._client.call(
            "PUT",
            self._path(f"/templates/{_enc(template_id)}/draft"),
            json_body={"template": template, "revision": revision},
        )

    def publish(self, template_id: str, accept_breaking: bool = False) -> Json:
        return self._client.call(
            "POST",
            self._path(f"/templates/{_enc(template_id)}/publish"),
            json_body={"acceptBreaking": True} if accept_breaking else None,
        )

    def versions(self, template_id: str) -> Json:
        return self._client.call_all(self._path(f"/templates/{_enc(template_id)}/versions"))

    def deploy(self, template_id: str, environment: str, version: int) -> Json:
        return self._client.call(
            "PUT",
            self._path(f"/templates/{_enc(template_id)}/environments/{_enc(environment)}"),
            json_body={"version": version},
        )

    def validate(
        self,
        template_id: str,
        data: Json,
        version: Optional[int] = None,
        environment: Optional[str] = None,
        layout: bool = False,
    ) -> Json:
        body = {"data": data, **_pin(version, environment)}
        if layout:
            body["layout"] = True
        return self._client.call("POST", self._path(f"/templates/{_enc(template_id)}/validate"), json_body=body)

    def generate(
        self,
        template_id: str,
        data: Json,
        version: Optional[int] = None,
        environment: Optional[str] = None,
        file_name: Optional[str] = None,
        pdf: Optional[Dict[str, Any]] = None,
        language: Optional[str] = None,
        idempotency_key: Optional[str] = None,
    ) -> Pdf:
        """One PDF now. Data problems raise PageloomError with code DATA_INVALID and details['errors']."""
        body = {"data": data, **_pin(version, environment)}
        for key, value in (("fileName", file_name), ("pdf", pdf), ("language", language)):
            if value is not None:
                body[key] = value
        answer = self._client.send(
            "POST",
            self._path(f"/templates/{_enc(template_id)}/generate"),
            json_body=body,
            idempotency_key=idempotency_key,
        )
        return self._client.pdf(answer)

    def import_template(self, name: str, format: str, source: Json = None, asset_id: Optional[str] = None) -> Json:
        """A new template from pdfme, HTML, a fillable PDF or a bundle; ``report`` lists what was approximated."""
        body: Dict[str, Any] = {"name": name, "format": format}
        if source is not None:
            body["source"] = source
        if asset_id is not None:
            body["assetId"] = asset_id
        return self._client.call("POST", self._path("/templates/import"), json_body=body)

    def export(self, template_id: str, version: Optional[int] = None) -> bytes:
        """The template (the draft, or a published version) as a zip bundle with its files."""
        answer = self._client.send(
            "GET", self._path(f"/templates/{_enc(template_id)}/export"), query={"version": version}
        )
        return answer.body

    def import_bundle(self, name: str, bundle: bytes) -> Json:
        import base64

        return self.import_template(name, "bundle", source=base64.b64encode(bundle).decode("ascii"))


class Html(_Part):
    def render(
        self,
        document: Union[str, Dict[str, Any]],
        data: Json = None,
        file_name: Optional[str] = None,
        pdf: Optional[Dict[str, Any]] = None,
    ) -> Pdf:
        """HTML to PDF with the native renderer; ``{{}}`` placeholders are filled from ``data``."""
        body: Dict[str, Any] = {"document": {"html": document} if isinstance(document, str) else document}
        for key, value in (("data", data), ("fileName", file_name), ("pdf", pdf)):
            if value is not None:
                body[key] = value
        return self._client.pdf(self._client.send("POST", self._path("/html/render"), json_body=body))


class Jobs(_Part):
    def create(
        self,
        template_id: str,
        records: List[Json],
        output: str = "zip",
        version: Optional[int] = None,
        environment: Optional[str] = None,
        name_field: Optional[str] = None,
        file_name: Optional[str] = None,
    ) -> Job:
        body = {"templateId": template_id, "records": records, "output": output, **_pin(version, environment)}
        if name_field is not None:
            body["nameField"] = name_field
        if file_name is not None:
            body["fileName"] = file_name
        return self._client.call("POST", self._path("/jobs"), json_body=body)

    def get(self, job_id: str) -> Job:
        return self._client.call("GET", self._path(f"/jobs/{_enc(job_id)}"))

    def list(self) -> Json:
        return self._client.call("GET", self._path("/jobs"))

    def wait(self, job_id: str, interval: float = 1.0, timeout: float = 600.0) -> Job:
        """Asks again until the job has succeeded or failed."""
        until = time.monotonic() + timeout
        while True:
            job = self.get(job_id)
            if job["status"] in ("succeeded", "failed"):
                return job
            if time.monotonic() + interval > until:
                raise PageloomConnectionError(f"job {job_id} is still {job['status']}")
            time.sleep(interval)
            interval = min(5.0, interval * 1.5)

    def download(self, job: Union[Job, str]) -> bytes:
        """The finished file of a job that succeeded."""
        fresh = self.get(job if isinstance(job, str) else job["id"])
        if not fresh.get("url"):
            raise PageloomError(409, {"code": "JOB_NOT_READY", "message": f"job is {fresh['status']}"}, None)
        url = urllib.parse.urljoin(self._client.base_url + "/", fresh["url"])
        with urllib.request.urlopen(url, timeout=self._client.timeout) as response:
            return response.read()


class Assets(_Part):
    def upload(self, file: bytes, name: str) -> Json:
        return self._client.call("POST", self._path("/assets"), form=_multipart(file, name, {"name": name}))

    def list(self, q: Optional[str] = None, before: Optional[str] = None, limit: Optional[int] = None) -> Json:
        return self._client.call("GET", self._path("/assets"), query={"q": q, "before": before, "limit": limit})

    def get(self, asset_id: str) -> Json:
        return self._client.call("GET", self._path(f"/assets/{_enc(asset_id)}"))

    def delete(self, asset_id: str) -> None:
        self._client.call("DELETE", self._path(f"/assets/{_enc(asset_id)}"))


class Credits(_Part):
    def get(self) -> Json:
        return self._client.call("GET", self._path("/credits"))

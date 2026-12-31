"""Shared atomic file I/O and safe URL/redaction helpers (stdlib only)."""
from __future__ import annotations

import json
import os
import pathlib
import re
import urllib.parse


def atomic_write_text(
    target: pathlib.Path | str,
    content: str,
    encoding: str = "utf-8",
    validate_json: bool = False,
) -> pathlib.Path:
    """Write text to a sibling temporary file, optionally validate JSON, and replace atomically."""
    dest = pathlib.Path(target)
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_name(f"{dest.name}.tmp.{os.getpid()}")
    try:
        tmp.write_text(content, encoding=encoding)
        if validate_json:
            json.loads(tmp.read_text(encoding=encoding))
        tmp.replace(dest)
    except Exception:
        try:
            tmp.unlink(missing_ok=True)
        except OSError:
            pass
        raise
    return dest


def redact_secret(text: object, api_key: str = "") -> str:
    """Mask literal API keys and query-string key parameters in error text."""
    out = str(text or "")
    if api_key:
        out = out.replace(str(api_key), "REDACTED")
    out = re.sub(r"(?i)(key=)[^&\s'\"]+", r"\1REDACTED", out)
    return out


def build_drive_url(endpoint_path: str, params: dict[str, str], api_key: str | None = None) -> str:
    """Build a Google Drive v3 API URL with properly quoted path and query values."""
    clean_path = endpoint_path if endpoint_path.startswith("/") else "/" + endpoint_path
    query_items = [(k, str(v)) for k, v in params.items() if v is not None]
    if api_key is not None:
        query_items.append(("key", str(api_key)))
    query = urllib.parse.urlencode(query_items, quote_via=urllib.parse.quote)
    return f"https://www.googleapis.com/drive/v3{clean_path}?{query}"

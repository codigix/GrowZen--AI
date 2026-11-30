"""A screenshot of one page of the project's own website, taken in headless Chrome, for the SEO audit report ("where to change it").

Same safety as backlinks/renderer.py: the address is validated first (no private / loopback / metadata hosts), Chrome is pinned to the validated IP,
every other hostname resolves to nothing, a throw-away profile, a hard time limit and at most two Chromes at once. Only the project's own host is allowed."""
import base64
import os
import shutil
import tempfile
from pathlib import Path
from urllib.parse import urlparse

from ..backlinks.renderer import RenderError, _run_chrome, _slots, find_chrome
from .url_safety import SSRFValidationError, resolve_and_validate

TIMEOUT_SECONDS = 30
MAX_BYTES = 4 * 1024 * 1024


def _host(u: str) -> str:
    h = (urlparse(u if "//" in u else f"//{u}").hostname or "").lower()
    return h[4:] if h.startswith("www.") else h


def same_site(url: str, website: str) -> bool:
    return bool(_host(url)) and _host(url) == _host(website or "")


def capture(url: str, mobile: bool = False) -> bytes:
    """PNG bytes of the top of the page (above the fold). Raises RenderError when it cannot be done safely or at all."""
    chrome = find_chrome()
    if not chrome:
        raise RenderError("Chrome is not installed (set CHROME_PATH to take screenshots)")
    try:
        v = resolve_and_validate(url)
    except SSRFValidationError as exc:
        raise RenderError(f"Refused: {exc}") from exc
    ips = list(v.resolved_ips)
    ip = next((i for i in ips if ":" not in i), None) or f"[{ips[0]}]"  # Chrome's host rules want an IPv4 address, or an IPv6 one in brackets
    profile = tempfile.mkdtemp(prefix="shot-profile-")
    out = Path(tempfile.mkdtemp(prefix="shot-out-")) / "page.png"
    try:
        cmd = [chrome, "--headless=new", "--disable-gpu", "--disable-extensions", "--disable-background-networking", "--disable-sync", "--mute-audio",
               "--no-first-run", "--hide-scrollbars", f"--user-data-dir={profile}",
               f"--host-resolver-rules=MAP {v.hostname} {ip} , MAP * ~NOTFOUND",
               "--virtual-time-budget=6000", f"--window-size={'390,800' if mobile else '1280,800'}", f"--screenshot={out}", url]
        if os.environ.get("CHROME_NO_SANDBOX") == "1":
            cmd.insert(2, "--no-sandbox")
        with _slots:
            _run_chrome(cmd, TIMEOUT_SECONDS)
        if not out.exists() or out.stat().st_size == 0:
            raise RenderError("Chrome returned no screenshot")
        data = out.read_bytes()
        if len(data) > MAX_BYTES:
            raise RenderError("The screenshot is too large")
        return data
    finally:
        shutil.rmtree(profile, ignore_errors=True)
        shutil.rmtree(out.parent, ignore_errors=True)


def capture_b64(url: str, mobile: bool = False) -> str:
    return "data:image/png;base64," + base64.b64encode(capture(url, mobile)).decode()

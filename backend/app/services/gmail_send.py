"""Send email through the Gmail API with the Google account connected to the business (no SMTP password needed).

Needs the gmail.send permission on the connection (connect the account again to grant it) and the Gmail API enabled in the Google Cloud project.
The message goes out from the connected account's own address and appears in its Sent folder.
"""
import base64
from email.message import EmailMessage

import httpx
from sqlalchemy.orm import Session

from ..models import Business, GoogleConnection
from . import gbp

SCOPE = "https://www.googleapis.com/auth/gmail.send"
SEND_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages/send"


class GmailError(RuntimeError):
    pass


def connection_for(db: Session, b: Business) -> GoogleConnection | None:
    c = db.get(GoogleConnection, b.connection_id) if b.connection_id else None
    return c if c and c.status == "active" and c.refresh_token_enc else None


def can_send(c: GoogleConnection | None) -> bool:
    return bool(c and SCOPE in (c.scopes or ""))


def send(c: GoogleConnection, to: str, subject: str, body: str, reply_to: str | None = None) -> str:
    """Send one plain-text email from the connected account. Returns the sender's address; raises GmailError with a readable reason."""
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = c.email, to, subject
    if reply_to:
        msg["Reply-To"] = reply_to
    msg.set_content(body)
    raw = base64.urlsafe_b64encode(msg.as_bytes()).decode()
    try:
        token = gbp.GbpClient(c)._token()  # noqa: SLF001 - the shared token cache of the connection
        r = httpx.post(SEND_URL, headers={"Authorization": f"Bearer {token}"}, json={"raw": raw}, timeout=30)
    except (gbp.GbpError, httpx.HTTPError) as exc:
        raise GmailError(f"Could not reach Gmail with {c.email}: {str(exc)[:160]}") from exc
    if r.status_code >= 400:
        try:
            err = r.json().get("error", {})
            msg_text = err.get("message") or ""
        except ValueError:
            msg_text = ""
        low = msg_text.lower()
        if "has not been used" in low or "is disabled" in low:
            raise GmailError("The Gmail API is not enabled in the Google Cloud project. Enable it (APIs & Services > Library > Gmail API), wait a few minutes, then send again.")
        if r.status_code in (401, 403):
            raise GmailError(f"Google did not allow {c.email} to send email ({msg_text[:120]}). Connect the Google account again and allow \"send email\".")
        raise GmailError(f"Gmail refused the message ({r.status_code}): {msg_text[:160]}")
    return c.email

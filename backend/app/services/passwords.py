"""Password hashing: salted scrypt (standard library), stored as scrypt$<salt>$<hash>."""
import hashlib
import hmac
import secrets
import threading

_N, _R, _P = 16384, 8, 1


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=salt.encode(), n=_N, r=_R, p=_P, dklen=64).hex()
    return f"scrypt${salt}${digest}"


def verify_password(password: str, stored: str | None) -> bool:
    try:
        scheme, salt, digest = (stored or "").split("$")
    except ValueError:
        return False
    if scheme != "scrypt":
        return False
    candidate = hashlib.scrypt(password.encode(), salt=salt.encode(), n=_N, r=_R, p=_P, dklen=64).hex()
    return hmac.compare_digest(candidate, digest)


# Passwords that were published in this project's source: a hash of one of these is a known credential.
KNOWN_DEFAULTS = ("Seo@1d86f6a045",)


def is_known_default(password_hash: str) -> bool:
    return any(verify_password(p, password_hash) for p in KNOWN_DEFAULTS)


# Per-user cache of is_known_default(), so a bulk check (e.g. diagnostics) doesn't re-run scrypt for every user
# on every call. Keyed by user id; the stored hash is the freshness check, so a password change (new hash) is
# simply a cache miss, never a stale answer. Bounded by the number of accounts, not by how often it is called.
_default_cache: dict[int, tuple[str, bool]] = {}
_default_cache_lock = threading.Lock()


def is_known_default_for(user_id: int, password_hash: str) -> bool:
    with _default_cache_lock:
        cached = _default_cache.get(user_id)
    if cached and cached[0] == password_hash:
        return cached[1]
    result = is_known_default(password_hash)
    with _default_cache_lock:
        _default_cache[user_id] = (password_hash, result)
    return result

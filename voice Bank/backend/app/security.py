"""PIN hashing, PIN lockout, signed session tokens, admin guard."""
import base64
import hashlib
import hmac
import json
import math
import time
from datetime import timedelta

import bcrypt
from fastapi import Depends, Header, Request

from .config import settings
from .db import get_db, immediate, parse_ts, ts, utcnow
from .errors import AppError
from .ratelimit import client_ip, limiter


# ---- PIN hashing ---------------------------------------------------------------------------------
def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode(), bcrypt.gensalt(rounds=10)).decode()


def is_hashed(stored) -> bool:
    return bool(stored) and str(stored).startswith("$2")


def verify_pin(stored, pin: str) -> bool:
    if stored is None or str(stored) == "":
        return False
    if is_hashed(stored):
        try:
            return bcrypt.checkpw(pin.encode(), str(stored).encode())
        except ValueError:
            return False
    return hmac.compare_digest(str(stored), pin)       # legacy plain-text PIN (upgraded on success)


def check_pin(conn, acc, pin: str, *, login: bool = False) -> None:
    """Verify PIN with lockout. Raises AppError. Failures are committed (never rolled back).

    The lock check, the PIN check and the attempt counter share one write transaction and re-read the
    account inside it, so parallel requests cannot get more guesses than the limit. Call it outside
    any other transaction.
    """
    acc_no = acc["account_number"]
    error = None
    with immediate(conn):
        now = utcnow()
        row = conn.execute("SELECT * FROM accounts WHERE account_number=?", (acc_no,)).fetchone()
        until = parse_ts(row["locked_until"]) if row and row["locked_until"] else None
        if not row:
            error = AppError("UNAUTHORIZED", 401)
        elif row["disabled"]:
            error = AppError("ACCOUNT_DISABLED", 403)
        elif until and until > now:
            error = AppError("ACCOUNT_LOCKED", 423, minutes=max(1, math.ceil((until - now).total_seconds() / 60)))
        elif verify_pin(row["pin"], pin):
            new_pin = row["pin"] if is_hashed(row["pin"]) else hash_pin(pin)
            conn.execute(
                "UPDATE accounts SET pin_attempts=0, locked_until=NULL, pin=? WHERE account_number=?", (new_pin, acc_no)
            )
        else:
            attempts = (row["pin_attempts"] or 0) + 1
            conn.execute("INSERT INTO security_events(account_number, kind) VALUES (?, 'pin_fail')", (acc_no,))
            if attempts >= settings.max_pin_attempts:
                conn.execute(
                    "UPDATE accounts SET pin_attempts=0, locked_until=? WHERE account_number=?",
                    (ts(now + timedelta(minutes=settings.lock_minutes)), acc_no),
                )
                error = AppError("ACCOUNT_LOCKED", 423, minutes=settings.lock_minutes)
            else:
                conn.execute("UPDATE accounts SET pin_attempts=? WHERE account_number=?", (attempts, acc_no))
                if login:
                    error = AppError("INVALID_CREDENTIALS", 401)
                else:
                    error = AppError("INVALID_PIN", 401, attempts_left=settings.max_pin_attempts - attempts)
    if error:
        raise error


# ---- face check ------------------------------------------------------------------------------------
def face_distance(a, b) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def check_face(conn, acc, face) -> None:
    """Compare a fresh face descriptor with the registered one. Raises AppError.

    Wrong faces are counted in their own window (security_events 'face_fail'), so a correct PIN cannot reset
    the count; after max_pin_attempts misses the account is locked like it is for wrong PINs.
    """
    acc_no = acc["account_number"]
    error = None
    with immediate(conn):
        now = utcnow()
        row = conn.execute("SELECT * FROM accounts WHERE account_number=?", (acc_no,)).fetchone()
        until = parse_ts(row["locked_until"]) if row and row["locked_until"] else None
        if not row:
            error = AppError("UNAUTHORIZED", 401)
        elif row["disabled"]:
            error = AppError("ACCOUNT_DISABLED", 403)
        elif until and until > now:
            error = AppError("ACCOUNT_LOCKED", 423, minutes=max(1, math.ceil((until - now).total_seconds() / 60)))
        elif not row["face_descriptor"]:
            error = AppError("FACE_NOT_ENROLLED", 403)
        elif face_distance(json.loads(row["face_descriptor"]), face) > settings.face_match_threshold:
            conn.execute("INSERT INTO security_events(account_number, kind) VALUES (?, 'face_fail')", (acc_no,))
            since = ts(now - timedelta(minutes=settings.lock_minutes))
            fails = conn.execute(
                "SELECT COUNT(*) c FROM security_events WHERE account_number=? AND kind='face_fail' AND created_at>=?",
                (acc_no, since),
            ).fetchone()["c"]
            if fails >= settings.max_pin_attempts:
                conn.execute("UPDATE accounts SET locked_until=? WHERE account_number=?",
                             (ts(now + timedelta(minutes=settings.lock_minutes)), acc_no))
                error = AppError("ACCOUNT_LOCKED", 423, minutes=settings.lock_minutes)
            else:
                error = AppError("FACE_MISMATCH", 401, attempts_left=settings.max_pin_attempts - fails)
    if error:
        raise error


def require_face(conn, acc, face) -> None:
    """Gate for credit/debit: the account must have a registered face and the request must carry a matching one."""
    if not settings.face_required:
        return
    if not acc["face_descriptor"]:
        raise AppError("FACE_NOT_ENROLLED", 403)
    if face is None:
        raise AppError("FACE_REQUIRED", 400)
    check_face(conn, acc, face)


# ---- session tokens (stateless, HMAC signed) ----------------------------------------------------------
def _b64(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(body: str) -> str:
    return _b64(hmac.new(settings.secret_key.encode(), body.encode(), hashlib.sha256).digest())


def create_session(account_number: int) -> str:
    body = _b64(json.dumps({"a": account_number, "e": int(time.time()) + settings.session_minutes * 60}).encode())
    return f"{body}.{_sign(body)}"


def parse_session(token: str) -> int:
    try:
        body, sig = token.split(".", 1)
        if not hmac.compare_digest(sig, _sign(body)):
            raise ValueError
        data = json.loads(_unb64(body))
        if int(data["e"]) < time.time():
            raise ValueError
        return int(data["a"])
    except Exception:
        raise AppError("UNAUTHORIZED", 401)


def current_account(authorization: str | None = Header(default=None), conn=Depends(get_db)):
    if not authorization or not authorization.lower().startswith("bearer "):
        raise AppError("UNAUTHORIZED", 401)
    account_number = parse_session(authorization[7:].strip())
    row = conn.execute("SELECT * FROM accounts WHERE account_number=?", (account_number,)).fetchone()
    if not row:
        raise AppError("UNAUTHORIZED", 401)
    if row["disabled"]:
        raise AppError("ACCOUNT_DISABLED", 403)
    return row


def verified_account(acc=Depends(current_account), x_pin: str | None = Header(default=None), conn=Depends(get_db)):
    """Session + the account PIN (X-Pin header) on every call. Used for viewing balance/history and for deposits."""
    if not x_pin or not (len(x_pin) == 4 and x_pin.isdigit()):
        raise AppError("PIN_REQUIRED", 401)
    check_pin(conn, acc, x_pin)
    return conn.execute("SELECT * FROM accounts WHERE account_number=?", (acc["account_number"],)).fetchone()


def admin_required(request: Request, x_admin_token: str | None = Header(default=None)) -> None:
    if not settings.admin_token:
        raise AppError("ADMIN_NOT_CONFIGURED", 503)
    key = "admin:" + client_ip(request)
    limiter.check(key, settings.admin_failures_per_15_min, 900)
    if not x_admin_token or not hmac.compare_digest(x_admin_token.encode(), settings.admin_token.encode()):
        limiter.hit(key, 900)
        raise AppError("ADMIN_UNAUTHORIZED", 401)

"""Face registration. The face itself is checked by security.require_face when money moves."""
import json

from fastapi import APIRouter, Depends

from ..db import get_db, immediate
from ..errors import AppError
from ..schemas import FaceEnrollIn
from ..security import current_account

router = APIRouter(prefix="/api/face", tags=["face"])


@router.post("/enroll", status_code=201)
def enroll(body: FaceEnrollIn, acc=Depends(current_account), conn=Depends(get_db)):
    """Register the face once, right after the first sign-in. Only the 128 numbers are stored, never a photo."""
    with immediate(conn):
        row = conn.execute("SELECT face_descriptor FROM accounts WHERE account_number=?", (acc["account_number"],)).fetchone()
        if row["face_descriptor"]:
            raise AppError("FACE_ALREADY_ENROLLED", 409)
        conn.execute(
            "UPDATE accounts SET face_descriptor=?, face_enrolled_at=datetime('now') WHERE account_number=?",
            (json.dumps([round(x, 6) for x in body.face]), acc["account_number"]),
        )
    return {"face_enrolled": True}

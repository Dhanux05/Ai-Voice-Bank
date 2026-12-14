"""Locked savings goal: one per customer. Money added here cannot be spent; it comes out only in one
piece, after the saved amount has reached the target. Adding and taking out go through /api/tx (PIN + face)."""
from fastapi import APIRouter, Depends

from ..db import get_db, immediate, ts, utcnow
from ..errors import AppError
from ..money import to_paise, from_paise
from ..schemas import SavingsGoalIn
from ..security import verified_account
from ..services import banking

router = APIRouter(prefix="/api/savings", tags=["savings"])


@router.get("")
def my_savings(acc=Depends(verified_account), conn=Depends(get_db)):
    g = banking.active_goal(conn, acc["account_number"])
    return {"goal": banking.goal_to_dict(g) if g else None}


@router.post("/goal", status_code=201)
def create_goal(body: SavingsGoalIn, acc=Depends(verified_account), conn=Depends(get_db)):
    """Setting a goal moves no money, so the PIN is enough."""
    with immediate(conn):
        if banking.active_goal(conn, acc["account_number"]):
            raise AppError("SAVINGS_EXISTS", 409)
        conn.execute("INSERT INTO savings_goals(account_number, name, target_amount, saved_amount, status, created_at) VALUES (?,?,?,?,?,?)",
                     (acc["account_number"], body.name, from_paise(to_paise(body.target)), 0, "Active", ts(utcnow())))
        g = banking.active_goal(conn, acc["account_number"])
    return {"goal": banking.goal_to_dict(g)}


@router.delete("/goal")
def remove_goal(acc=Depends(verified_account), conn=Depends(get_db)):
    """Only an empty goal can be removed (for example a wrong target). A goal with money in it stays locked."""
    with immediate(conn):
        g = banking.active_goal(conn, acc["account_number"])
        if not g:
            raise AppError("SAVINGS_NONE", 404)
        if to_paise(g["saved_amount"]) > 0:
            raise AppError("SAVINGS_NOT_EMPTY", 409)
        conn.execute("DELETE FROM savings_goals WHERE id=?", (g["id"],))
    return {"goal": None}

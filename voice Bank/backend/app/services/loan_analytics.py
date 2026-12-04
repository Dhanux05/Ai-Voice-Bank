"""Loan analytics for the charts: the last 12 months of repayments and what is still left to pay.

Everything is derived from `loans` and `loan_payments`, so it works for old data too.
`account_number=None` means the whole bank (admin); a number means one customer.
Money is returned in rupees, like the rest of the API."""
from ..db import utcnow


def month_keys(n: int = 12) -> list:
    """['2025-12', ..., '2026-11'] - the last n calendar months, oldest first, ending this month (UTC)."""
    now = utcnow()
    keys = []
    for i in range(n - 1, -1, -1):
        m = now.month - i
        y = now.year
        while m <= 0:
            m += 12
            y -= 1
        keys.append(f"{y:04d}-{m:02d}")
    return keys


def _m(value) -> str:
    return str(value or "")[:7]          # 'YYYY-MM' of a 'YYYY-MM-DD HH:MM:SS' value


def loan_analytics(conn, account_number=None, months: int = 12) -> dict:
    where, args = ("", ()) if account_number is None else ("WHERE account_number=?", (account_number,))
    loans = conn.execute(
        f"SELECT loan_id, loan_type, principal, total_payable, status, disbursed_date, closed_date FROM loans {where}",
        args).fetchall()
    pays = conn.execute(f"SELECT loan_id, amount, interest_component, payment_date FROM loan_payments {where}", args).fetchall()

    keys = month_keys(months)
    out = []
    for k in keys:
        paid_cum = {}
        paid_month = 0.0
        for p in pays:
            pm = _m(p["payment_date"])
            if pm <= k:
                paid_cum[p["loan_id"]] = paid_cum.get(p["loan_id"], 0.0) + p["amount"]
            if pm == k:
                paid_month += p["amount"]
        remaining = 0.0
        lent_month = 0.0
        for l in loans:
            dm, cm = _m(l["disbursed_date"]), _m(l["closed_date"])
            if dm == k:
                lent_month += l["principal"]
            if dm <= k and not (cm and cm <= k):
                remaining += max(l["total_payable"] - paid_cum.get(l["loan_id"], 0.0), 0.0)
        out.append({"month": k, "paid_total": round(sum(paid_cum.values()), 2), "remaining": round(remaining, 2),
                    "paid_in_month": round(paid_month, 2), "lent_in_month": round(lent_month, 2)})

    paid_all = sum(p["amount"] for p in pays)
    active = [l for l in loans if l["status"] == "Active"]
    paid_by_loan = {}
    for p in pays:
        paid_by_loan[p["loan_id"]] = paid_by_loan.get(p["loan_id"], 0.0) + p["amount"]
    to_pay = sum(max(l["total_payable"] - paid_by_loan.get(l["loan_id"], 0.0), 0.0) for l in active)
    return {
        "months": out,
        "totals": {"loans": len(loans), "active": len(active), "closed": len(loans) - len(active),
                   "borrowed": round(sum(l["principal"] for l in loans), 2),
                   "paid": round(paid_all, 2), "remaining": round(to_pay, 2),
                   "interest_paid": round(sum(p["interest_component"] for p in pays), 2)},
    }

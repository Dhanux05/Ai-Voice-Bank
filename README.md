# AI Voice Banking

FastAPI + SQLite backend, plain HTML/JS frontend. English, Hindi and Kannada voice banking with an admin panel.

## Setup (first time only)

```powershell
cd "C:\Users\Dell\Downloads\Ai-Voice-Bank\Ai-Voice-Bank\voice Bank\backend"
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements.txt
copy .env.example .env
notepad .env        # set ADMIN_TOKEN and SECRET_KEY
```

## Run

```powershell
cd "C:\Users\Dell\Downloads\Ai-Voice-Bank\Ai-Voice-Bank\voice Bank\backend"
.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 5000
```

- App: http://localhost:5000
- Admin panel: http://localhost:5000/admin.html (sign in with `ADMIN_TOKEN`)
- API docs: http://localhost:5000/docs

Press Ctrl+F5 in the browser after any update. Stop the server with Ctrl+C.

## Production

In `backend/.env` (or the host's environment settings):

- `APP_ENV=production`
- `SECRET_KEY`: random, at least 32 characters
- `ADMIN_TOKEN`: random, at least 24 characters
- `DB_PATH`: a file on a persistent disk

The server refuses to start in production with weak secrets.

```
pip install -r requirements.txt
python run.py
```

- Serve over HTTPS: browsers block the microphone on plain HTTP (except localhost).
- Run a single process: rate limits are kept in memory.
- Behind a reverse proxy, set `FORWARDED_ALLOW_IPS` to the proxy's address, or all users share one rate limit.

## Database (run from the `backend` folder, venv active; file is `voice Bank\bank.db`)

```powershell
copy ..\bank.db ..\bank.backup.db                      # backup
python -m app.scripts.init_db                          # create tables
python -m app.scripts.migrate_legacy                   # upgrade an old database (backs up first)
python -m app.scripts.seed                             # demo accounts: 9876543210/1234, 9876543211/5678
python -c "import sqlite3;c=sqlite3.connect('../bank.db');[print(r) for r in c.execute('select account_number,full_name,phone,balance,disabled from accounts')]"
python -c "import sqlite3;c=sqlite3.connect('../bank.db');[print(r) for r in c.execute('select timestamp,transaction_type,from_account,to_account,amount from transactions order by id desc limit 20')]"
python -c "import sqlite3;c=sqlite3.connect('../bank.db');[print(r) for r in c.execute('select loan_id,account_number,principal,total_payable,outstanding_balance,emis_paid,tenure_months,status from loans')]"
copy ..\bank.backup.db ..\bank.db                      # restore backup (stop the server first)
del ..\bank.db; python -m app.scripts.init_db          # start empty (deletes all data)
```

## Tests

```powershell
pytest -q
```

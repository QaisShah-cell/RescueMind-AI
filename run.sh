#!/bin/bash
# Mac / Linux launcher:  bash run.sh
cd "$(dirname "$0")"
if [ ! -d venv ]; then python3 -m venv venv; fi
if [ ! -f venv/installed.flag ]; then
  venv/bin/pip install -r requirements.txt && touch venv/installed.flag
fi
(sleep 3; (xdg-open http://127.0.0.1:8000 || open http://127.0.0.1:8000) >/dev/null 2>&1) &
venv/bin/python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000

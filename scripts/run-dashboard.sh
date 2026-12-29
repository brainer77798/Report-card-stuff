#!/usr/bin/env bash
# Run the Streamlit analytics dashboard locally.
#
# Streamlit does not read .env.local, so this script copies the two public settings from it
# and nothing else. Server secrets (SUPABASE_SECRET_KEY, BACKEND_SHARED_SECRET, RESEND_API_KEY)
# are never exported to the dashboard process.
#
# Usage: scripts/run-dashboard.sh            (opens on http://localhost:8501)
#        scripts/run-dashboard.sh --server.port 8600

set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f .env.local ]; then
  echo "Missing .env.local. Copy .env.example to .env.local and fill in the public values." >&2
  exit 1
fi

if [ ! -x .venv/bin/streamlit ]; then
  echo "Missing .venv. Create it once with:" >&2
  echo "  python3.14 -m venv .venv && .venv/bin/python -m pip install -r requirements-dev.txt" >&2
  exit 1
fi

for name in NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY; do
  value="$(grep -E "^${name}=" .env.local | tail -n 1 | cut -d= -f2- | tr -d '\r' || true)"
  value="${value#\"}"
  value="${value%\"}"
  value="${value#\'}"
  value="${value%\'}"
  export "${name}=${value}"
done

exec .venv/bin/streamlit run streamlit_app.py "$@"

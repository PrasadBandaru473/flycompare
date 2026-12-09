#!/usr/bin/env bash
# oc-probe.sh — drive OpenClaw's browser via the local gateway and dump the
# snapshot into this folder so Claude can read it from the shared project dir
# (no more copy-pasting terminal output).
#
# Usage:
#   bash flycompare/scripts/oc-probe.sh "<url>"          # uses profile from .env (or 'user')
#   PROFILE=user SLEEP=15 bash flycompare/scripts/oc-probe.sh "<url>"
#
# Reads OPENCLAW_GATEWAY_URL / OPENCLAW_GATEWAY_TOKEN from backend/.env.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
ENV_FILE="$HERE/../backend/.env"
OUT="$HERE/out"
mkdir -p "$OUT"

getenv() { grep -E "^$1=" "$ENV_FILE" 2>/dev/null | tail -1 | cut -d= -f2-; }

GATEWAY_URL="$(getenv OPENCLAW_GATEWAY_URL)"; GATEWAY_URL="${GATEWAY_URL:-http://127.0.0.1:18789}"
TOKEN="${OPENCLAW_GATEWAY_TOKEN:-$(getenv OPENCLAW_GATEWAY_TOKEN)}"
PROFILE="${PROFILE:-$(getenv OPENCLAW_BROWSER_PROFILE)}"; PROFILE="${PROFILE:-user}"
SLEEP="${SLEEP:-15}"
URL="${1:-https://www.wego.com/flights/searches/cdxb-cbom-2026-06-24:cbom-cdxb-2026-06-26/economy/1a:0c:0i?adults=1&cabin=economy&sort=score&order=desc}"

invoke() { # $1=action  $2=json-args
  curl -sS "$GATEWAY_URL/tools/invoke" \
    -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
    -d "{\"tool\":\"browser\",\"action\":\"$1\",\"args\":$2}"
}

echo "Gateway : $GATEWAY_URL"
echo "Profile : $PROFILE"
echo "URL     : $URL"
echo "--- navigate ---"
invoke navigate "{\"profile\":\"$PROFILE\",\"url\":\"$URL\"}" | tee "$OUT/navigate.json"; echo
echo "--- waiting ${SLEEP}s for fares to render ---"
sleep "$SLEEP"
echo "--- snapshot ---"
invoke snapshot "{\"profile\":\"$PROFILE\",\"urls\":true}" > "$OUT/snapshot.json"

python3 - "$OUT/snapshot.json" "$OUT/snapshot.txt" <<'PY'
import sys, json, re
raw = open(sys.argv[1]).read()
try:
    d = json.loads(raw)
    t = d["result"]["content"][0]["text"]
except Exception as e:
    t = "PARSE-ERROR: %s\nRAW(first 800): %s" % (e, raw[:800])
open(sys.argv[2], "w").write(t)
print("snapshot chars:", len(t))
print("--- fare-like lines ---")
pat = re.compile(r"(AED|USD|INR|\d[\d,]{2,}|non-?stop|\bstops?\b|\d+\s*h(r|ours?)?|Emirates|IndiGo|Air India|flydubai|SpiceJet|Vistara|Etihad|Qatar)", re.I)
hits = [ln.strip() for ln in t.splitlines() if pat.search(ln)]
for ln in hits[:60]:
    print(ln[:160])
print("--- total fare-like lines:", len(hits))
PY

echo ""
echo "Wrote: $OUT/snapshot.json  and  $OUT/snapshot.txt"
echo "Claude can now read flycompare/scripts/out/snapshot.txt directly."

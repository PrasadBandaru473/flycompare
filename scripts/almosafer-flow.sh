#!/usr/bin/env bash
# almosafer-flow.sh — run the 2-step Almosafer flight search COLD (no cookies,
# no cf_clearance), to see (a) the initiate response shape and (b) whether the
# poll returns fares. Run from your Mac. Saves raw JSON to scripts/out/.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/out"; mkdir -p "$OUT"

BASE='https://www.almosafer.com/api/v3/flights/flight'
QUERY='DMM-JED/2026-06-25/Economy/1Adult'
TOKEN="${ALMOSAFER_API_TOKEN:?set ALMOSAFER_API_TOKEN}"

common=(
  -H 'accept: application/json, text/javascript'
  -H "token: $TOKEN"
  -H "x-authorization: Bearer $TOKEN"
  -H 'x-app-name: ct-web-flights-app-desktop-almosafer'
  -H 'x-currency: SAR'
  -H 'x-locale: en'
  -H 'x-platform: web'
  -H 'x-tz: Asia/Calcutta'
  -H 'origin: https://www.almosafer.com'
  -H "referer: https://www.almosafer.com/en/flights/$QUERY"
  -H 'user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36'
)

echo "=== STEP 1: initiate (GET /flight/search) cold ==="
curl -sS -i "$BASE/search?query=$QUERY" \
  "${common[@]}" \
  -H 'x-bt: next' \
  > "$OUT/01-search-init.txt" 2>&1
echo "status: $(head -1 "$OUT/01-search-init.txt")   bytes: $(wc -c < "$OUT/01-search-init.txt")"

echo ""
echo "=== STEP 2: poll (POST /flight/async-search-result) cold, using captured cursor ==="
curl -sS -i "$BASE/async-search-result" \
  "${common[@]}" \
  -H 'content-type: application/json' \
  -H 'x-bt: next' \
  -H 'x-filters: a' \
  -H 'x-nexus-session-id: 019ed024-3429-7344-a9b7-8378fa0a6b31' \
  --data-raw '{"next":{"nid":"1781608494115407082","get":[{"cid":"1b4758b5","info":{"uid":"SAMOSAAPI","code":"ONE","chnr":"J9"}},{"cid":"9170b61b","info":{"uid":"cont-amd-sau","code":"AMD","chnr":"0"}},{"cid":"8608fa6b","info":{"uid":"default","code":"ONE","chnr":"F3"}},{"cid":"6fd581e9","info":{"uid":"default","code":"ONE","chnr":"XY"}},{"cid":"9aab6225","info":{"uid":"SAUDI","code":"ONE","chnr":"FZ"}}],"let":[],"hashedKey":"7bb6623a2a970b83530ebe38d38c1ce8"},"request":{"leg":[{"index":0,"originId":"DMM","destinationId":"JED","departure":"2026-06-25","nearByOriginId":false,"nearByDestinationId":false,"preferredCabin":"Economy","nonstop":false}],"searchType":"Oneway","isRoundTrip":false,"preferredAirline":[],"pax":{"adult":1,"totalSeats":1,"child":0,"infant":0},"query":"DMM-JED/2026-06-25/Economy/1Adult","cabin":"Economy"}}' \
  > "$OUT/02-async-result.txt" 2>&1
echo "status: $(head -1 "$OUT/02-async-result.txt")   bytes: $(wc -c < "$OUT/02-async-result.txt")"

echo ""
echo "Saved: $OUT/01-search-init.txt  and  $OUT/02-async-result.txt"

#!/usr/bin/env bash
# almosafer-api-probe.sh — fire the captured Almosafer search API WITHOUT the
# Cloudflare cookie blob, to see whether the endpoint is reachable cold or whether
# Cloudflare/auth blocks it. Run from your Mac (residential IP). Writes the full
# response (status + headers + body) to scripts/out/ so Claude can read it.
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/out"; mkdir -p "$OUT"
RESP="$OUT/almosafer-api.txt"

URL='https://www.almosafer.com/api/v3/flights/flight/async-search-result'

# Functional headers kept; ALL cookies dropped (no cf_clearance / __cf_bm).
# Token kept as captured (appears static in the frontend).
curl -sS -i "$URL" \
  -H 'accept: application/json, text/javascript' \
  -H 'content-type: application/json' \
  -H 'origin: https://www.almosafer.com' \
  -H 'referer: https://www.almosafer.com/en/flights/RUH-JED/2026-06-17/Economy/1Adult?originAirports=RUH,RUJ' \
  -H 'user-agent: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36' \
  -H "token: ${ALMOSAFER_API_TOKEN:?set ALMOSAFER_API_TOKEN}" \
  -H "x-authorization: Bearer $ALMOSAFER_API_TOKEN" \
  -H 'x-app-name: ct-web-flights-app-desktop-almosafer' \
  -H 'x-currency: SAR' \
  -H 'x-locale: en' \
  -H 'x-platform: web' \
  --data-raw '{"next":{"nid":"1781606992782794559","get":[{"cid":"f3678dba","info":{"uid":"SAUDI","code":"ONE","chnr":"FZ"}},{"cid":"12f2b7e9","info":{"uid":"cont-amd-sau","code":"AMD","chnr":"0"}},{"cid":"9f08ce3","info":{"uid":"default","code":"ONE","chnr":"F3"}},{"cid":"66be1bab","info":{"uid":"default","code":"ONE","chnr":"XY"}},{"cid":"48e630c8","info":{"uid":"default","code":"ONE","chnr":"RX"}}],"let":[],"hashedKey":"a74993b6fba1ebe28b6c036c2a5a5df9"},"request":{"leg":[{"index":0,"originId":"RUH","destinationId":"JED","departure":"2026-06-17","nearByOriginId":false,"nearByDestinationId":false,"preferredCabin":"Economy","nonstop":false}],"searchType":"Oneway","isRoundTrip":false,"preferredAirline":[],"pax":{"adult":1,"totalSeats":1,"child":0,"infant":0},"query":"RUH-JED/2026-06-17/Economy/1Adult","cabin":"Economy"}}' \
  > "$RESP" 2>&1

echo "HTTP status line (headers):"
head -1 "$RESP"
echo ""
echo "Total bytes: $(wc -c < "$RESP")"
echo "Full response saved to: $RESP"

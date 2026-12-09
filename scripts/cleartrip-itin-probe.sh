#!/usr/bin/env bash
# cleartrip-itin-probe.sh — see what the Cleartrip itinerary endpoint returns for
# a given itinerary id (HTML page vs JSON, cold vs needs-session). Saves the
# response to scripts/out/ for Claude to inspect.
#
# Usage: bash cleartrip-itin-probe.sh "<itinId>"
#   default itinId is the one you pasted; replace with a FRESH one if it 404s
#   (do a search on cleartrip.ae, open a flight, copy the id from the URL:
#    /en/flights/itinerary/<itinId>/info ).
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"; OUT="$HERE/out"; mkdir -p "$OUT"

ITIN="${1:-NI7380eaf32c-1c31-4f79-a002-260617115250}"
UA='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36'

probe () { # $1=label  $2=url
  local f="$OUT/itin-$1.txt"
  echo "=== $1: $2"
  curl -sS -i "$2" \
    -H 'accept: application/json, text/javascript, text/html' \
    -H 'accept-language: en' -H 'app-agent: DESKTOP' -H 'preferred-language: en' \
    -H 'x_traffic_channel: ct_scrapper' -H "user-agent: $UA" \
    > "$f" 2>&1
  echo "   status: $(head -1 "$f")   bytes: $(wc -c < "$f")"
  echo "   ctype : $(grep -i '^content-type:' "$f" | head -1)"
  echo "   saved : $f"
}

# (a) the itinerary details API you gave — expected to return flight details JSON
probe api "https://www.cleartrip.ae/itin/itinerary/${ITIN}"
# (b) the page URL (fallback / for reference)
probe page "https://www.cleartrip.ae/en/flights/itinerary/${ITIN}/info?ancillaryEnabled=false"
echo "done"

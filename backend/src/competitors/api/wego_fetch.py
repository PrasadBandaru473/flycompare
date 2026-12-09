#!/usr/bin/env python3
"""wego cold fetch helper for the FlyCompare backend.

Node/axios's TLS+header fingerprint is challenged by Cloudflare (403), but Python's
urllib passes cold (no cookies/cf_clearance). So the backend shells out to this
helper for wego's calls; it prints the final results snapshot JSON to stdout and
the backend parses + matches it in TS.

  create: POST https://sa.wego.com/api/v3/metasearch/flights/searches -> {search:{id}}
  poll:   GET  .../searches/{id}/results?offset=N&isLastPolling=false

IMPORTANT — wego streams a LARGE result set and PAGINATES via `offset`. Each poll
returns a batch of fares; the real client advances `offset` by the number of fares
consumed and keeps polling until the stream is exhausted (offsets observed up in
the ~2000 range for a busy route). Reading only offset=0 yields ~30 fares and
misses everything further down (e.g. an Air India direct), which then "no match".
So here we PAGINATE: advance offset when a page returns new fares, wait at the same
offset when a page is empty (results still streaming in server-side), and merge
fares/trips/legs/airlines across pages into one snapshot — bounded by WEGO_MAX_MS.

Usage: wego_fetch.py ORIGIN DEST DEP [RET|-] [ADULTS] [CHILDREN] [INFANTS] [CABIN]
Env: WEGO_BASE_URL, WEGO_CURRENCY, WEGO_SITE_CODE, WEGO_MAX_MS, WEGO_MAX_POLLS
Exit 0 + JSON snapshot on success; exit 1 + stderr message on failure.
"""
import json, os, sys, time, uuid, urllib.request, urllib.error

BASE = os.environ.get("WEGO_BASE_URL", "https://sa.wego.com/api/v3/metasearch/flights")
CURRENCY = os.environ.get("WEGO_CURRENCY", "SAR")
SITE_CODE = os.environ.get("WEGO_SITE_CODE", "SA")
MAX_MS = int(os.environ.get("WEGO_MAX_MS", "16000"))
MAX_POLLS = int(os.environ.get("WEGO_MAX_POLLS", "24"))
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36")

ORIGIN = sys.argv[1]
DEST   = sys.argv[2]
DEP    = sys.argv[3]
RET    = sys.argv[4] if len(sys.argv) > 4 and sys.argv[4] not in ("", "-") else None
ADULTS   = int(sys.argv[5]) if len(sys.argv) > 5 else 1
CHILDREN = int(sys.argv[6]) if len(sys.argv) > 6 else 0
INFANTS  = int(sys.argv[7]) if len(sys.argv) > 7 else 0
CABIN    = sys.argv[8] if len(sys.argv) > 8 else "economy"

CLIENT_ID = str(uuid.uuid4())
SESSION_ID = str(uuid.uuid4())
H = {
    "accept": "*/*",
    "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
    "content-type": "application/json",
    "origin": "https://sa.wego.com",
    "referer": "https://sa.wego.com/en/flights",
    "user-agent": UA,
    "x-wego-client-id": CLIENT_ID,
    "x-wego-session-id": SESSION_ID,
    "x-wego-site-code": SITE_CODE,
}

def err(msg):
    sys.stderr.write(msg + "\n")
    sys.exit(1)

legs = [{"outboundDate": DEP, "departureCityCode": ORIGIN, "arrivalCityCode": DEST}]
if RET:
    legs.append({"outboundDate": RET, "departureCityCode": DEST, "arrivalCityCode": ORIGIN})

body = {
    "paymentMethodIds": [3, 5, 6, 7, 10, 13, 15, 209],
    "search": {
        "adultsCount": max(1, ADULTS), "appType": "WEB_APP", "cabin": CABIN,
        "childrenCount": CHILDREN,
        "clientCreatedAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
        "currencyCode": CURRENCY, "deviceType": "DESKTOP", "infantsCount": INFANTS,
        "legs": legs, "locale": "en", "shopcashClickId": "",
        "showWegoFares": True, "siteCode": SITE_CODE, "userLoggedIn": False,
        "showWegoFaresOnly": False, "showOfferEngineFares": False,
    },
    "providersRestriction": {"codes": [], "type": "BL"},
}

create_url = f"{BASE}/searches?clientId={CLIENT_ID}&currencyCode={CURRENCY}&locale=en"
try:
    req = urllib.request.Request(create_url, data=json.dumps(body).encode(), headers=H, method="POST")
    with urllib.request.urlopen(req, timeout=15) as r:
        j = json.loads(r.read().decode("utf-8", "replace"))
    search_id = (j.get("search") or {}).get("id") or j.get("id")
except urllib.error.HTTPError as e:
    err(f"create HTTP {e.code}")
except Exception as e:
    err(f"create error: {e!r}")

if not search_id:
    err("no searchId")

# ── Paginated, accumulating poll ──────────────────────────────────────────────
deadline = time.time() + MAX_MS / 1000.0
base = None                 # first snapshot — keeps non-list metadata (search, etc.)
merged_fares = {}           # fare.id -> fare
merged_trips = {}           # trip.id -> trip
merged_legs = {}            # leg.id -> leg
airlines_map = {}           # code -> name
total_count = 0
offset = 0
no_progress = 0
last_flush_done = False

def merge(j):
    global total_count
    al = j.get("airlines")
    if isinstance(al, list):
        for a in al:
            if a.get("code"):
                airlines_map[a["code"]] = a.get("name")
    elif isinstance(al, dict):
        for k, v in al.items():
            airlines_map[k] = (v.get("name") if isinstance(v, dict) else v)
    for t in (j.get("trips") or []):
        if t.get("id"):
            merged_trips[t["id"]] = t
    for l in (j.get("legs") or []):
        if l.get("id"):
            merged_legs[l["id"]] = l
    new = 0
    for f in (j.get("fares") or []):
        k = f.get("id") or json.dumps(f, sort_keys=True)
        if k not in merged_fares:
            merged_fares[k] = f
            new += 1
    c = j.get("count")
    if isinstance(c, int) and c > total_count:
        total_count = c
    return new

for i in range(MAX_POLLS):
    if time.time() >= deadline:
        break
    last_poll = time.time() + 2.0 >= deadline  # final attempt → ask wego to flush
    flag = "true" if last_poll else "false"
    if last_poll:
        last_flush_done = True
    url = (f"{BASE}/searches/{search_id}/results"
           f"?locale=en&currencyCode={CURRENCY}&clientId={CLIENT_ID}&offset={offset}&isLastPolling={flag}")
    try:
        req = urllib.request.Request(url, headers=H)
        with urllib.request.urlopen(req, timeout=15) as r:
            j = json.loads(r.read().decode("utf-8", "replace"))
    except Exception as e:
        if base is None:
            err(f"poll error: {e!r}")
        break
    if base is None:
        base = j
    page_n = len(j.get("fares") or [])
    new = merge(j)
    server_done = bool(j.get("isLastPolling") is True or j.get("isCompleted") or j.get("completed"))

    if new > 0:
        offset += page_n        # consumed this batch → advance the cursor
        no_progress = 0
    else:
        no_progress += 1        # empty/duplicate page: wait at same offset for more to stream

    have_all = total_count and len(merged_fares) >= total_count
    if (server_done and new == 0) or (have_all and new == 0) or no_progress >= 4:
        break
    time.sleep(0.7)

if base is None:
    err("no snapshot")

# One final flush with isLastPolling=true if we never sent it (e.g. broke early on
# no_progress) — wego returns its complete remaining set on the last-polling call.
if not last_flush_done and time.time() < deadline + 4:
    try:
        url = (f"{BASE}/searches/{search_id}/results"
               f"?locale=en&currencyCode={CURRENCY}&clientId={CLIENT_ID}&offset=0&isLastPolling=true")
        with urllib.request.urlopen(urllib.request.Request(url, headers=H), timeout=15) as r:
            merge(json.loads(r.read().decode("utf-8", "replace")))
    except Exception:
        pass

base["fares"] = list(merged_fares.values())
base["trips"] = list(merged_trips.values())
base["legs"] = list(merged_legs.values())
base["airlines"] = [{"code": c, "name": n} for c, n in airlines_map.items()]
base["count"] = total_count or len(merged_fares)
sys.stdout.write(json.dumps(base))

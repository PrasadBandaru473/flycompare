#!/usr/bin/env python3
"""Probe wego's CREATE-search POST COLD (no cookies/cf_clearance) to decide if
wego is server-deployable. If create works cold -> get searchId -> poll results cold.

  POST https://sa.wego.com/api/v3/metasearch/flights/searches  (returns {id: "...msr"})
  GET  .../searches/{id}/results?...&offset=N&isLastPolling=false  (poll until isLastPolling/no new)

Run from your Mac. Saves scripts/out/wego-create.txt and wego-results.txt.

Usage: python3 wego-create-probe.py [FROM] [TO] [DEP YYYY-MM-DD] [RET YYYY-MM-DD|-]
"""
import json, os, sys, time, uuid, urllib.parse, urllib.request, urllib.error

FROM = sys.argv[1] if len(sys.argv) > 1 else "DXB"
TO   = sys.argv[2] if len(sys.argv) > 2 else "BOM"
DEP  = sys.argv[3] if len(sys.argv) > 3 else "2026-06-24"
RET  = sys.argv[4] if len(sys.argv) > 4 else "2026-06-26"  # "-" = one-way

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36")
CLIENT_ID = str(uuid.uuid4())
SESSION_ID = str(uuid.uuid4())
outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)

legs = [{"outboundDate": DEP, "departureCityCode": FROM, "arrivalCityCode": TO}]
if RET and RET != "-":
    legs.append({"outboundDate": RET, "departureCityCode": TO, "arrivalCityCode": FROM})

# COLD: no Cookie header at all (no cf_clearance / __cf_bm).
COMMON = {
    "accept": "*/*",
    "accept-language": "en-GB,en-US;q=0.9,en;q=0.8",
    "content-type": "application/json",
    "origin": "https://sa.wego.com",
    "referer": "https://sa.wego.com/en/flights",
    "user-agent": UA,
    "x-wego-client-id": CLIENT_ID,
    "x-wego-session-id": SESSION_ID,
    "x-wego-site-code": "SA",
}

create_url = ("https://sa.wego.com/api/v3/metasearch/flights/searches"
              f"?clientId={CLIENT_ID}&currencyCode=SAR&locale=en")
body = {
    "paymentMethodIds": [3, 5, 6, 7, 10, 13, 15, 209],
    "search": {
        "adultsCount": 1, "appType": "WEB_APP", "cabin": "economy",
        "childrenCount": 0, "clientCreatedAt": time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime()),
        "currencyCode": "SAR", "deviceType": "DESKTOP", "infantsCount": 0,
        "legs": legs, "locale": "en", "shopcashClickId": "",
        "showWegoFares": True, "siteCode": "SA", "userLoggedIn": False,
        "showWegoFaresOnly": False, "showOfferEngineFares": False,
    },
    "providersRestriction": {"codes": [], "type": "BL"},
}

print("=== CREATE (cold, no cookies) ===")
print("POST", create_url)
search_id = None
try:
    req = urllib.request.Request(create_url, data=json.dumps(body).encode(),
                                 headers=COMMON, method="POST")
    with urllib.request.urlopen(req, timeout=25) as r:
        raw = r.read().decode("utf-8", "replace")
        print("HTTP", r.status, "ctype:", r.headers.get("content-type"), "bytes:", len(raw))
    open(os.path.join(outdir, "wego-create.txt"), "w").write(raw)
    print("head:", raw[:400].replace("\n", " "))
    try:
        j = json.loads(raw)
        search_id = j.get("id") or (j.get("search") or {}).get("id")
        print("searchId:", search_id)
    except Exception as e:
        print("json parse failed:", e)
except urllib.error.HTTPError as e:
    b = e.read().decode("utf-8", "replace")
    open(os.path.join(outdir, "wego-create.txt"), "w").write(b)
    print("HTTPError", e.code)
    print("body:", b[:400].replace("\n", " "))
except Exception as e:
    print("error:", repr(e))

if not search_id:
    print("\nNo searchId -> create blocked cold. Stop.")
    sys.exit(0)

print("\n=== POLL RESULTS (cold) ===")
offset = 0
for i in range(8):
    url = ("https://sa.wego.com/api/v3/metasearch/flights/searches/"
           f"{search_id}/results?locale=en&currencyCode=SAR&clientId={CLIENT_ID}"
           f"&offset={offset}&isLastPolling=false")
    try:
        req = urllib.request.Request(url, headers=COMMON)
        with urllib.request.urlopen(req, timeout=25) as r:
            raw = r.read().decode("utf-8", "replace")
            print(f"poll#{i} offset={offset} HTTP {r.status} bytes={len(raw)}")
        if i == 0:
            open(os.path.join(outdir, "wego-results.txt"), "w").write(raw)
        try:
            j = json.loads(raw)
            fares = j.get("fares") or j.get("result", {}).get("fares") or []
            count = j.get("count") or j.get("resultsCount")
            print(f"   fares={len(fares)} count={count} keys={list(j.keys())[:8]}")
            new_off = j.get("offset", j.get("nextOffset"))
            if new_off and new_off != offset:
                offset = new_off
            else:
                offset += len(fares)
            if j.get("isLastPolling") is True or (i > 0 and not fares):
                print("   last polling.")
                break
        except Exception as e:
            print("   json parse failed:", e)
            break
    except urllib.error.HTTPError as e:
        print(f"poll#{i} HTTPError {e.code}")
        break
    except Exception as e:
        print("   error:", repr(e))
        break
    time.sleep(1.5)

print("\nWrote out/wego-create.txt and out/wego-results.txt")

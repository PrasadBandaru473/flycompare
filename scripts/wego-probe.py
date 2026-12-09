#!/usr/bin/env python3
"""Probe wego cold (no cookies) to see which endpoint is callable server-side:
  A) srv.wego.com/compare/flights/search  — stateless GET, maybe NOT Cloudflare-walled
  B) www.wego.com/api/v3/metasearch/.../results — polling endpoint, behind Cloudflare
Run from your Mac. Saves scripts/out/wego-srv.txt and wego-www.txt.

Usage: python3 wego-probe.py [FROM] [TO] [DEPART YYYY-MM-DD] [RETURN YYYY-MM-DD|-]
"""
import json, os, sys, uuid, urllib.parse, urllib.request, urllib.error

FROM = sys.argv[1] if len(sys.argv) > 1 else "DXB"
TO   = sys.argv[2] if len(sys.argv) > 2 else "BOM"
DEP  = sys.argv[3] if len(sys.argv) > 3 else "2026-06-24"
RET  = sys.argv[4] if len(sys.argv) > 4 else "2026-06-26"  # use "-" for one-way

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36")
outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)

def get(url, headers, path):
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=20) as r:
            body = r.read().decode("utf-8", "replace")
        open(os.path.join(outdir, path), "w").write(body)
        print(f"  HTTP {r.status}  ctype={r.headers.get('content-type')}  bytes={len(body)}  -> {path}")
        print("  head:", body[:300].replace("\n", " "))
    except urllib.error.HTTPError as e:
        b = e.read().decode("utf-8", "replace")
        open(os.path.join(outdir, path), "w").write(b)
        print(f"  HTTPError {e.code}  -> {path}")
        print("  body:", b[:300].replace("\n", " "))
    except Exception as e:
        print("  error:", repr(e))

cid = str(uuid.uuid4())
print("=== A) srv.wego.com/compare/flights/search (cold) ===")
srv = {
    "site_code": "US", "locale": "en",
    "departure_city_code": FROM, "departure_country_code": "AE", "departure_date": DEP,
    "arrival_city_code": TO, "arrival_country_code": "IN",
    "placement_type": "leaderboard", "device_type": "DESKTOP",
}
if RET and RET != "-":
    srv["return_date"] = RET
get("https://srv.wego.com/compare/flights/search?" + urllib.parse.urlencode(srv),
    {"accept": "application/json, text/plain, */*", "origin": "https://www.wego.com",
     "referer": "https://www.wego.com/", "user-agent": UA,
     "x-wego-client-id": cid, "x-wego-session-id": str(uuid.uuid4())},
    "wego-srv.txt")

print("\n=== B) www.wego.com metasearch results (cold; captured searchId, likely Cloudflare-gated) ===")
www = ("https://www.wego.com/api/v3/metasearch/flights/searches/beeeb289a1e2834msr/results"
       f"?locale=en&currencyCode=USD&clientId={cid}&offset=0&isLastPolling=false")
get(www, {"accept": "*/*", "content-type": "application/json",
          "origin": "https://www.wego.com", "referer": "https://www.wego.com/", "user-agent": UA},
    "wego-www.txt")

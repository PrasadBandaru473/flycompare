#!/usr/bin/env python3
"""Probe Cleartrip.ae flight search (jsonV3) cold, to capture the response shape.
Writes scripts/out/cleartrip-raw.json (full body) + prints status, size, and the
top-level structure so we can build the parser.

Usage: python3 test-cleartrip.py [FROM] [TO] [DD/MM/YYYY]
       (defaults: DXB BOM 27/09/2026)
"""
import json, os, sys, urllib.request, urllib.parse, urllib.error

FROM = sys.argv[1] if len(sys.argv) > 1 else "DXB"
TO   = sys.argv[2] if len(sys.argv) > 2 else "BOM"
DATE = sys.argv[3] if len(sys.argv) > 3 else "27/09/2026"

params = {
    "from": FROM, "to": TO,
    "origin": FROM, "destination": TO,
    "depart_date": DATE,
    "class": "Economy",
    "adults": "1", "childs": "0", "infants": "0",
    "mobileApp": "true", "responseType": "jsonV3",
    "utm_currency": "AED", "dc_enabled": "true",
    "x_traffic_channel": "ct_scrapper",
}
url = "https://cleartrip.ae/flight/search/v2/results?" + urllib.parse.urlencode(params)

headers = {
    "accept": "application/json", "accept-encoding": "identity",
    "accept-language": "en", "app-agent": "DESKTOP", "content-type": "application/json",
    "preferred-language": "en", "x-multi-airline": "true", "x-time-zone": "Asia/Calcutta",
    "x_ct_sourcetype": "DESKTOP", "x_traffic_channel": "ct_scrapper",
    "user-agent": ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
                   "(KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36"),
    "referer": "https://www.cleartrip.ae/flights/results",
}

outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)
rawpath = os.path.join(outdir, "cleartrip-raw.json")

def describe(v, depth=0):
    if depth > 2: return "…"
    if isinstance(v, dict):
        return "{" + ", ".join(list(v.keys())[:30]) + "}"
    if isinstance(v, list):
        return f"[{len(v)}]" + (" e0=" + describe(v[0], depth + 1) if v else "")
    return type(v).__name__

print("GET", url, "\n")
try:
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read().decode("utf-8", "replace")
        print("HTTP", r.status, " bytes:", len(body))
    open(rawpath, "w").write(body)
    try:
        d = json.loads(body)
        print("\ntop-level:", describe(d))
        if isinstance(d, dict):
            for k, v in list(d.items())[:30]:
                print(f"  {k}: {describe(v, 1)}")
    except Exception as e:
        print("not JSON / parse error:", e)
        print(body[:800])
    print("\nwrote", rawpath)
except urllib.error.HTTPError as e:
    b = e.read().decode("utf-8", "replace")
    open(rawpath, "w").write(b)
    print("HTTPError", e.code, "\n", b[:1000])
except Exception as e:
    print("error:", repr(e))

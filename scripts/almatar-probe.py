#!/usr/bin/env python3
"""Probe Almatar's flight search to capture its shapes:
  1) POST /api/v3/flights-consumer/search  -> JSON containing a searchId
  2) GET (SSE) /api/v3/flights-consumer/search/results/{searchId} -> streamed offers
Run from your Mac. Saves scripts/out/almatar-search.json and almatar-results.txt.

Usage: python3 almatar-probe.py [ORIGIN] [DEST] [UNIX_DEPART_SECONDS]
  defaults to the captured RUH->DXB example (most likely to return data).
"""
import json, os, re, sys, time, urllib.request, urllib.error

ORIGIN = sys.argv[1] if len(sys.argv) > 1 else "RUH"
DEST   = sys.argv[2] if len(sys.argv) > 2 else "DXB"
DEPART = sys.argv[3] if len(sys.argv) > 3 else "1784073600"  # ~2026-07, future

BASE = "https://almatar.com/api/v3/flights-consumer"
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36")
HEAD = {
    "accept": "application/json, text/plain, */*",
    "accept-language": "en",
    "content-type": "application/json",
    "origin": "https://almatar.com",
    "referer": "https://almatar.com/en/flights/list/",
    "platform": "web",
    "ab-testing": "c28",
    "device-id": "c68a7b53-5eb6-3a4d-0067-4b9a70045e5b",
    "x-ccc": "in",
    "x-market": "ww",
    "user-agent": UA,
}

outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)

def find_id(obj):
    if isinstance(obj, str):
        return obj if re.fullmatch(r"[0-9a-f]{24}", obj) else None
    if isinstance(obj, dict):
        for v in obj.values():
            r = find_id(v)
            if r: return r
    if isinstance(obj, list):
        for v in obj:
            r = find_id(v)
            if r: return r
    return None

body = {
    "requestId": str(int(time.time() * 1000)),
    "currency": "SAR",
    "classType": "Economy",
    "connectionType": "OneWay",
    "directFlights": False,
    "flexibleDates": False,
    "legs": [{
        "departDateTime": str(DEPART),
        "destinationCode": DEST,
        "originCode": ORIGIN,
        "originLocationType": "A",
        "destinationLocationType": "A",
    }],
    "pax": {"adult": 1, "child": 0, "lapInfant": 0, "infantOnChair": 0},
    "responseVersion": "r4",
    "accumulateResp": True,
}

print(f"POST {BASE}/search  ({ORIGIN}->{DEST} @ {DEPART})")
try:
    req = urllib.request.Request(f"{BASE}/search", data=json.dumps(body).encode(), headers=HEAD, method="POST")
    with urllib.request.urlopen(req, timeout=25) as r:
        raw = r.read().decode("utf-8", "replace")
    open(os.path.join(outdir, "almatar-search.json"), "w").write(raw)
    print("  status 200, bytes", len(raw))
except urllib.error.HTTPError as e:
    raw = e.read().decode("utf-8", "replace")
    open(os.path.join(outdir, "almatar-search.json"), "w").write(raw)
    print("  HTTPError", e.code, raw[:300]); sys.exit(0)
except Exception as e:
    print("  POST error:", repr(e)); sys.exit(0)

try:
    parsed = json.loads(raw)
except Exception:
    parsed = {}
search_id = find_id(parsed)
print("  searchId:", search_id)
if not search_id:
    print("  could not find searchId — inspect almatar-search.json"); sys.exit(0)

# SSE results stream
url = f"{BASE}/search/results/{search_id}?ab-testing=c28"
print(f"SSE {url}")
sse_head = dict(HEAD); sse_head["accept"] = "text/event-stream"; sse_head.pop("content-type", None)
lines, deadline = [], time.time() + 18
try:
    req = urllib.request.Request(url, headers=sse_head)
    with urllib.request.urlopen(req, timeout=18) as r:
        while time.time() < deadline:
            ln = r.readline()
            if not ln: break
            lines.append(ln.decode("utf-8", "replace"))
except Exception as e:
    lines.append(f"\n[stream ended: {e!r}]\n")
body_txt = "".join(lines)
open(os.path.join(outdir, "almatar-results.txt"), "w").write(body_txt)
print("  results bytes:", len(body_txt), "(saved almatar-results.txt)")

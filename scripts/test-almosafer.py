#!/usr/bin/env python3
"""Validate the Almosafer API client logic end-to-end, cold, from this machine.
Mirrors backend/src/competitors/api/almosaferApi.ts: initiate -> poll -> cheapest
-> SAR->AED. Writes scripts/out/almosafer-unified.json for Claude to read.

Usage:
  python3 test-almosafer.py [ORIGIN] [DEST] [YYYY-MM-DD]
  (defaults: DXB BOM 2026-08-15)
"""
import json, os, sys, urllib.request, urllib.parse, urllib.error

BASE = "https://www.almosafer.com/api/v3/flights/flight"
TOKEN = os.environ.get("ALMOSAFER_API_TOKEN", "")
CURRENCY = "SAR"
FX_SAR_AED = 0.98
UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/149.0.0.0 Safari/537.36")
AIRLINES = {"EK":"Emirates","FZ":"flydubai","EY":"Etihad","SV":"Saudia","XY":"flynas",
            "F3":"flyadeal","J9":"Jazeera Airways","WY":"Oman Air","GF":"Gulf Air",
            "QR":"Qatar Airways","6E":"IndiGo","AI":"Air India","SG":"SpiceJet",
            "UK":"Vistara","IX":"Air India Express"}

origin = sys.argv[1] if len(sys.argv) > 1 else "DXB"
dest   = sys.argv[2] if len(sys.argv) > 2 else "BOM"
date   = sys.argv[3] if len(sys.argv) > 3 else "2026-08-15"
query  = f"{origin}-{dest}/{date}/Economy/1Adult"

def headers(extra=None):
    h = {"accept":"application/json, text/javascript","accept-encoding":"identity",
         "token":TOKEN,"x-authorization":f"Bearer {TOKEN}",
         "x-app-name":"ct-web-flights-app-desktop-almosafer","x-currency":CURRENCY,
         "x-locale":"en","x-platform":"web","x-bt":"next","user-agent":UA,
         "origin":"https://www.almosafer.com"}
    if extra: h.update(extra)
    return h

def get(url):
    req = urllib.request.Request(url, headers=headers())
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.loads(r.read().decode("utf-8"))

def post(url, body):
    data = json.dumps(body).encode("utf-8")
    req = urllib.request.Request(url, data=data, method="POST",
            headers=headers({"content-type":"application/json","x-filters":"a"}))
    with urllib.request.urlopen(req, timeout=20) as r:
        return json.loads(r.read().decode("utf-8"))

outdir = os.path.join(os.path.dirname(os.path.abspath(__file__)), "out")
os.makedirs(outdir, exist_ok=True)
outpath = os.path.join(outdir, "almosafer-unified.json")

def finish(obj):
    print(json.dumps(obj, indent=2))
    open(outpath, "w").write(json.dumps(obj, indent=2))
    print("\nwrote", outpath)
    sys.exit(0)

try:
    init = get(f"{BASE}/search?query=" + urllib.parse.quote(query, safe="-/"))
    nxt, request = init.get("next"), init.get("request")
    if not nxt or not request:
        finish({"competitor":"almosafer","query":query,"error":"no cursor from initiate","raw":init})

    itineraries, legmap = [], {}
    polls = 0
    for _ in range(5):
        polls += 1
        poll = post(f"{BASE}/async-search-result", {"next":nxt, "request":request})
        for r in poll.get("res", []):
            d = r.get("data") or {}
            itineraries += d.get("itinerary") or []
            for l in (d.get("leg") or []):
                if l.get("id"): legmap[l["id"]] = l
        nxt = poll.get("next")
        if not nxt or not (nxt.get("get") or []): break

    best = None
    for it in itineraries:
        t = ((it.get("price") or {}).get("totals") or {}).get("total")
        if isinstance(t, (int, float)) and t > 0 and (best is None or t < best[0]):
            best = (t, it)

    if not best:
        finish({"competitor":"almosafer","query":query,"polls":polls,
                "itineraries_found":len(itineraries),"error":"no itineraries"})

    total, it = best
    carrier = it.get("validatingCarrier") or ""
    dur = stops = 0
    for lid in it.get("legId", []):
        leg = legmap.get(lid, {})
        v = (leg.get("duration") or {}).get("value")
        if isinstance(v, (int, float)): dur += v
        if isinstance(leg.get("stopCount"), (int, float)): stops += leg["stopCount"]

    finish({
        "competitor":"almosafer","query":query,"polls":polls,
        "itineraries_found":len(itineraries),
        "priceRaw":total,"currency":CURRENCY,"priceAED":round(total*FX_SAR_AED),
        "airline":AIRLINES.get(carrier, carrier or "Unknown"),
        "stops":stops,"duration":f"{dur//60}h {dur%60}m",
    })
except urllib.error.HTTPError as e:
    body = e.read().decode("utf-8", "replace")[:1200]
    finish({"competitor":"almosafer","query":query,"httpError":e.code,"body":body})
except Exception as e:
    finish({"competitor":"almosafer","query":query,"error":repr(e)})

#!/usr/bin/env python3
"""Checks opening lines and endgame goals against Stockfish through the dev bridge."""
import json, sys, urllib.request, concurrent.futures as cf
from pathlib import Path
D = Path(__file__).resolve().parent.parent / "src/data"
def call(cmd, **a):
    r = urllib.request.urlopen(urllib.request.Request("http://localhost:1421/call", json.dumps({"cmd": cmd, "args": a}).encode()))
    return json.load(r)
START = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"
def opening(o, l):
    r = call("review_san", startFen=START, moves=l["moves"].split())
    if "err" in r: return f"{o['name']} / {l['name']}: {r['err']}"
    v = r["ok"]; mine = 0 if o["side"] == "white" else 1
    bad = [f"{i+1}.{p['san']} loses {p['loss']:.0f}% (best {p['bestSan']})" for i, p in enumerate(v["plies"]) if i % 2 == mine and p["loss"] > 6]
    notes = [n for n in l["notes"] if (int(n) - 1) % 2 != mine or int(n) > len(v["plies"])]
    e = v["plies"][-1]["eval"]; end = f"end cp {e['cp']}"
    return f"{o['name']} / {l['name']}: {end} {bad or ''} {'BAD NOTES ' + str(notes) if notes else ''}"
def endgame(g):
    r = call("eval", fen=g["fen"], depth=30, multipv=1)
    if "err" in r: return f"{g['name']}: {r['err']}"
    l = r["ok"][0]; s = 1 if g["side"] == "white" else -1
    sc = (l["mate"] or 0) * s * 1000 or (l["cp"] or 0) * s
    ok = sc > 250 if g["goal"] == "win" else abs(sc) < 100
    return f"{'ok  ' if ok else 'BAD '} {g['name']}: goal {g['goal']} score {sc}"
with cf.ThreadPoolExecutor(6) as ex:
    jobs = [ex.submit(opening, o, l) for o in json.load(open(D / "openings.json")) for l in o["lines"]] + [ex.submit(endgame, g) for g in json.load(open(D / "endgames.json"))]
    for j in jobs: print(j.result())

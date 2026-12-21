"""Batch-prepare all photograph-backed coins (02..19, skipping already built 01, 16, 18)."""
import os, subprocess, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = os.path.join(ROOT, "tools", "sources")
SCRIPT = os.path.join(ROOT, "tools", "prepare_coin.py")

JOBS = [
    ("02", ["--obv", f"{S}/02_met_obv.jpg", "--rev", f"{S}/02_met_rev.jpg", "--metal", "gold", "--size", "1024"]),
    ("03", ["--pair", f"{S}/03.jpeg", "--metal", "silver", "--size", "1024"]),
    ("04", ["--pair", f"{S}/04.jpeg", "--metal", "gold", "--size", "1024"]),
    ("05", ["--pair", f"{S}/05.jpeg", "--metal", "gold", "--size", "1024"]),
    ("06", ["--pair", f"{S}/06.jpeg", "--metal", "silver", "--size", "1024"]),
    ("07", ["--pair", f"{S}/07.jpeg", "--metal", "silver", "--size", "1024"]),
    ("08", ["--pair", f"{S}/08.jpeg", "--metal", "silver", "--size", "1024"]),
    ("09", ["--obv", f"{S}/09.jpeg", "--metal", "silver", "--size", "1024"]),
    ("10", ["--pair", f"{S}/10.jpeg", "--metal", "silver", "--size", "1024", "--boost", "1.5"]),
    ("11", ["--pair", f"{S}/11.jpeg", "--metal", "gold", "--size", "1024"]),
    ("12", ["--pair", f"{S}/12.jpeg", "--metal", "gold", "--size", "1024"]),
    ("13", ["--pair", f"{S}/13.jpeg", "--metal", "silver", "--size", "1024"]),
    ("14", ["--pair", f"{S}/14.jpeg", "--metal", "brass", "--size", "1024"]),
    ("15", ["--obv", f"{S}/15.jpeg", "--metal", "gold", "--size", "1024"]),
    ("17", ["--obv", f"{S}/17_met_b.jpg", "--rev", f"{S}/17_met_a.jpg", "--metal", "gold", "--size", "1024"]),
    ("19", ["--obv", f"{S}/19a.jpeg", "--rev", f"{S}/19b.jpeg", "--circle", "--metal", "silver", "--size", "1024"]),
]

for cid, args in JOBS:
    cmd = [sys.executable, SCRIPT, cid] + args
    print("==>", cid, flush=True)
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 and "--pair" in args:
        print(f"  retrying {cid} with --split...", flush=True)
        r = subprocess.run(cmd + ["--split"], capture_output=True, text=True)
    if r.returncode != 0:
        print(f"  FAILED {cid}:\n{r.stderr}", flush=True)
    else:
        print(" ", r.stdout.strip(), flush=True)

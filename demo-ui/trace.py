"""Run the simulator on test configs and turn its real output into JSON for the trace viewer.

Usage (from anywhere):
  python demo-ui/trace.py                    # every config in input/ that is a test config
  python demo-ui/trace.py sched os_sc        # only these configs

Writes demo-ui/traces/<config>.json and demo-ui/traces/index.json. A config whose run
fails (non-zero exit, timeout, or no scheduling events) is listed in index.json as failed
and is not offered by the viewer.
"""
import datetime
import json
import re
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = Path(__file__).resolve().parent / "traces"
TIMEOUT_S = 60
SLOT = re.compile(r"Time slot\s+(\d+)")


def parse(text):
    slot = 0
    procs, running, segs, mem = {}, {}, [], []
    held = {}  # (pid, region) -> bytes currently allocated

    def handle(s):
        s = s.strip()
        m = re.search(r"Loaded a process at input/proc/(\S+), PID: (\d+) PRIO: (\d+)", s)
        if m:
            procs[int(m[2])] = {"pid": int(m[2]), "name": m[1], "prio": int(m[3]), "load": slot}
        m = re.search(r"CPU (\d+): Dispatched process\s+(\d+)", s)
        if m:
            running[int(m[1])] = (int(m[2]), slot)
        m = re.search(r"CPU (\d+): (?:Put process|Processed)\s+(\d+)", s)
        if m and int(m[1]) in running:
            pid, start = running.pop(int(m[1]))
            segs.append({"cpu": int(m[1]), "pid": pid, "start": start, "end": slot})
        m = re.search(r"PID=(\d+) - Region=(\d+) - Address=\w+ - Size=(\d+) byte", s)
        if m:
            held[(int(m[1]), int(m[2]))] = int(m[3])
            mem.append({"slot": slot, "pid": int(m[1]), "region": int(m[2]), "bytes": int(m[3])})
        m = re.search(r"(?<![\w=])PID=(\d+) - Region=(\d+)$", s)
        if m:
            held.pop((int(m[1]), int(m[2])), None)
            mem.append({"slot": slot, "pid": int(m[1]), "region": int(m[2]), "bytes": 0})

    for line in text.replace("\r", "").split("\n"):
        pos = 0
        for m in SLOT.finditer(line):  # threads can interleave a slot marker mid-line
            handle(line[pos:m.start()])
            slot = int(m[1])
            pos = m.end()
        handle(line[pos:])
    for cpu, (pid, start) in running.items():
        segs.append({"cpu": cpu, "pid": pid, "start": start, "end": slot, "open": True})
    segs.sort(key=lambda g: (g["cpu"], g["start"]))
    return {"last_slot": slot, "processes": sorted(procs.values(), key=lambda p: p["pid"]),
            "segments": segs, "memory_events": mem}


def run_config(name):
    t0 = time.time()
    try:
        r = subprocess.run(["./os", name], cwd=ROOT, capture_output=True, timeout=TIMEOUT_S)
    except subprocess.TimeoutExpired:
        return {"config": name, "ok": False, "reason": f"timeout after {TIMEOUT_S}s"}
    text = r.stdout.decode("utf-8", "replace")
    info = {"config": name, "rc": r.returncode, "seconds": round(time.time() - t0, 2),
            "ran_at": datetime.datetime.now().isoformat(timespec="seconds")}
    if r.returncode != 0:
        return {**info, "ok": False, "reason": f"exit code {r.returncode}"}
    trace = parse(text)
    if not trace["segments"]:
        return {**info, "ok": False, "reason": "no scheduling events in output"}
    cfg = (ROOT / "input" / name).read_text().replace("\r", "").split("\n")[0].split()
    trace["cpus"] = int(cfg[1]) if len(cfg) == 3 else len({g["cpu"] for g in trace["segments"]})
    (OUT / f"{name}.json").write_text(json.dumps({**info, "ok": True, **trace}))
    return {**info, "ok": True, "segments": len(trace["segments"]), "processes": len(trace["processes"])}


def main():
    if not (ROOT / "os").exists():
        sys.exit("./os not found: build it first (see README, Demo UI).")
    names = sys.argv[1:] or sorted(p.name for p in (ROOT / "input").iterdir() if p.is_file())
    for n in names:
        if not re.fullmatch(r"[\w.-]+", n) or not (ROOT / "input" / n).is_file():
            sys.exit(f"unknown config: {n}")
    OUT.mkdir(exist_ok=True)
    results = []
    for n in names:
        res = run_config(n)
        print(n, "ok" if res["ok"] else "FAILED: " + res["reason"])
        results.append(res)
    (OUT / "index.json").write_text(json.dumps(results, indent=1))


if __name__ == "__main__":
    main()

"""Run from the repository root with python -m evaluation.benchmark."""

import csv
from evaluation.datasets import challenge, independent
import json
import os
import platform
import socket
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from itertools import product
from pathlib import Path
from statistics import mean
from time import perf_counter, sleep
from urllib.request import Request, urlopen

from server import demo, store
from server.engine import Knowledge, infer, embed

HERE = Path(__file__).parent
LIBRARY = [
    ("Book loans", "2026-01-01", "Official", "Members can borrow books for 28 days."),
    ("Book loans", "2026-07-01", "Official", "Members can borrow books for 21 days."),
    ("Rooms", "2026-01-01", "Standard", "Study rooms can be reserved for 3 hours."),
    ("Rooms", "2026-07-01", "Standard", "Study rooms can be reserved for 2 hours."),
    (
        "Cards",
        "2026-01-01",
        "Official",
        "Library cards expire after 12 months. A replacement library card costs $5.",
    ),
    (
        "Cards",
        "2026-07-01",
        "Official",
        "Library cards expire after 24 months. A replacement library card costs $8.",
    ),
    ("Access", "2026-01-01", "Official", "Students may not use the research database from home."),
    ("Access", "2026-07-01", "Official", "Students may use the research database from home."),
    ("Reading room", "2026-01-01", "Standard", "Visitors may not eat meals in the reading room."),
]


def metrics(expected, predictions):
    def ratio(n, d):
        return round(n / d, 4) if d else None

    def binary(label):
        tp = sum(a == b == label for a, b in zip(expected, predictions))
        fp = predictions.count(label) - tp
        fn = expected.count(label) - tp
        n = len(expected)
        return dict(
            tp=tp,
            fp=fp,
            fn=fn,
            tn=n - tp - fp - fn,
            accuracy=ratio(n - fp - fn, n),
            precision=ratio(tp, tp + fp),
            recall=ratio(tp, tp + fn),
            f1=ratio(2 * tp, 2 * tp + fp + fn),
        )

    return dict(
        accuracy=ratio(sum(a == b for a, b in zip(expected, predictions)), len(expected)),
        outdated=binary("outdated"),
        contradiction=binary("contradiction"),
    )


METHODS = ("baseline", "dated", "keyword", "semantic", "truthsync")


def measure(samples):
    cases = []
    cold = {m: [] for m in METHODS}
    warm = {m: [] for m in METHODS}
    citation = {m: [] for m in METHODS}
    for row, indexes in samples:
        cases.append(row)
        for method in METHODS:
            kb = indexes.get(method, indexes["keyword"])

            def predict():
                if method == "baseline":
                    return kb.baseline(row["text"]), []
                if method == "dated":
                    return kb.dated_baseline(row["text"], row["date"]), []
                result = kb.verify(row["text"], row["date"])
                return result["status"], result["claims"][0]["citations"]

            infer.cache_clear()
            embed.cache_clear()
            for timings in (cold, warm):
                start = perf_counter()
                row[method], cites = predict()
                timings[method].append(1000 * (perf_counter() - start))
            if row.get("expected_version") and method not in ("baseline", "dated"):
                hit = bool(
                    cites
                    and cites[0]["title"] == row["genre"]
                    and cites[0]["version"] == row["expected_version"]
                    and not cites[0].get("historical")
                )
                if row["label"] == "outdated":
                    hit = hit and any(
                        c.get("historical") and c["version"] == 1 and c["title"] == row["genre"]
                        for c in cites
                    )
                citation[method].append(hit)
                row[method + "Citation"] = hit
        if "key" in row:
            del row["text"]
        if len(cases) % 100 == 0:
            print(len(cases), "cases", flush=True)
    report = {"cases": cases}
    for method in METHODS:
        scores = metrics([r["label"] for r in cases], [r[method] for r in cases])
        errors = sum(r[method] == "verified" and r["label"] != "verified" for r in cases)
        negatives = sum(r["label"] != "verified" for r in cases)
        report[method] = dict(
            scores,
            meanMs=round(mean(cold[method]), 3),
            warmMs=round(mean(warm[method]), 3),
            falselyVerified=errors,
            negatives=negatives,
            citations=len(citation[method]),
            correctCitations=sum(citation[method]),
        )
    print("Accuracy", {k: report[k]["accuracy"] for k in METHODS}, flush=True)
    return report


def indexes(rows):
    return {
        method: Knowledge(rows, mode)
        for method, mode in (("keyword", "keyword"), ("semantic", "semantic"), ("truthsync", "hybrid"))
    }


def add_source(db, src):
    title, start, authority, body = src
    store.insert_doc(db, title, start, None, authority, body)


def impact():
    with store.connection(":memory:") as db:
        db.executescript(store.SCHEMA)
        for i in (0, 2, 4, 8):
            add_source(db, demo.SOURCES[i])
        kb = Knowledge(db.execute("SELECT * FROM documents"))
        for t in demo.OLD:
            result, ms = store.analyze(kb, t, "2026-01-15")
            assert result["status"] == "verified"
            store.save_check(db, t, None, result, ms)
        for i in (1, 3, 5, 9):
            add_source(db, demo.SOURCES[i])
        kb = Knowledge(db.execute("SELECT * FROM documents"))
        changed = store.recheck(db, kb, "2026-12-24")
        rows = db.execute("SELECT * FROM checks WHERE status='outdated'").fetchall()
        for row in rows:
            fix = json.loads(row["result"])["claims"][0]["correction"]
            if fix:
                result, ms = store.analyze(kb, fix, "2026-12-24")
                if result["status"] == "verified":
                    store.revise(db, row, fix, result, ms, "Correction approved", True)
        remaining = db.execute("SELECT count(*) FROM checks WHERE status='outdated'").fetchone()[0]
        return dict(
            changed=changed,
            initial=len(rows),
            remaining=remaining,
            reduction=(1 - remaining / len(rows)) if rows else None,
        )


def load(cases):
    with tempfile.TemporaryDirectory() as folder:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        host = f"http://127.0.0.1:{port}/api/demo/"
        proc = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "server.app:app",
                "--port",
                str(port),
                "--log-level",
                "warning",
            ],
            env=dict(
                {k: v for k, v in os.environ.items() if not k.startswith("TRUTHSYNC_")},
                TRUTHSYNC_DATA=folder,
            ),
        )
        try:
            for _ in range(240):
                if proc.poll() is not None:
                    raise RuntimeError("Benchmark server could not start")
                try:
                    with urlopen(host + "summary", timeout=2) as res:
                        assert res.status == 200
                    break
                except OSError:
                    sleep(0.15)
            else:
                raise TimeoutError("Benchmark server was not ready")

            def send(row):
                payload = json.dumps({"text": row["text"], "as_of": row["date"]}).encode()
                req = Request(
                    host + "verify", data=payload, headers={"Content-Type": "application/json"}
                )
                start = perf_counter()
                try:
                    with urlopen(req, timeout=30) as res:
                        if res.status == 200 and json.load(res)["id"]:
                            return (perf_counter() - start) * 1000
                except (OSError, ValueError, KeyError):
                    return None

            for row in cases:
                assert send(row) is not None
            levels = []
            for clients in (1, 4, 8, 16, 32):
                requests = cases * 3
                with ThreadPoolExecutor(max_workers=clients) as executor:
                    start = perf_counter()
                    times = sorted(t for t in executor.map(send, requests) if t is not None)
                    duration = perf_counter() - start
                levels.append(
                    dict(
                        clients=clients,
                        requests=len(requests),
                        errors=len(requests) - len(times),
                        rps=round(len(times) / duration, 1),
                        p95=round(times[int(0.95 * (len(times) - 1))], 2) if times else None,
                        mean=round(mean(times), 2) if times else None,
                    )
                )
            return levels
        finally:
            proc.terminate()
            proc.wait(timeout=15)


def suite(cases, sources):
    if isinstance(cases, str):
        with (HERE / cases).open(encoding="utf-8") as f:
            cases = list(csv.DictReader(f))
    with store.connection(":memory:") as db:
        db.executescript(store.SCHEMA)
        for src in sources:
            add_source(db, src)
        models = indexes(db.execute("SELECT * FROM documents ORDER BY id DESC").fetchall())
    return dict(**measure((r, models) for r in cases), documents=len(sources))


def scale():
    levels = []
    for size, unique in ((100, 4), (1000, 4), (5000, 4), (100, 100)):
        with store.connection(":memory:") as db:
            db.executescript(store.SCHEMA)
            for i in (0, 2, 4, 8):
                add_source(db, demo.SOURCES[i])
            kb = Knowledge(db.execute("SELECT * FROM documents"))
            responses = (
                demo.OLD
                if unique == 4
                else [" ".join(items) for items in product(demo.OLD, repeat=4)][:unique]
            )
            results = [store.analyze(kb, t, "2026-01-15") for t in responses]
            for i in range(size):
                n = i % len(results)
                store.save_check(db, responses[n], None, *results[n])
            for i in (1, 3, 5, 9):
                add_source(db, demo.SOURCES[i])
            kb = Knowledge(db.execute("SELECT * FROM documents"))
            infer.cache_clear()
            embed.cache_clear()
            start = perf_counter()
            changed = store.recheck(db, kb, "2026-12-24", run_id=store.queue(db, None, "2026-12-24"))
            levels.append(
                dict(
                    rows=size,
                    unique=len(set(responses)),
                    changed=changed,
                    ms=round(1000 * (perf_counter() - start), 2),
                )
            )
    return levels


if __name__ == "__main__":
    output = HERE / "results.json"
    if "--timings-only" in sys.argv:
        report = json.loads(output.read_text(encoding="utf-8"))
    else:
        report = suite("cases.csv", demo.SOURCES)
        report["library"] = suite("library.csv", LIBRARY)
        report["challenge"] = suite(*challenge())
        report["independent"] = measure((r, indexes(docs)) for r, docs in independent())
        (HERE.parent / "test-results/scores.json").write_text(json.dumps(report), encoding="utf-8")
    report.update(
        impact=impact(),
        scale=scale(),
        platform=f"{platform.system()} {platform.machine()}, Python {platform.python_version()}, {os.cpu_count()} logical processors",
    )
    report["load"] = load(report["cases"])
    report["at"] = store.now().isoformat()
    print(report["impact"], report["scale"], report["load"])
    output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")

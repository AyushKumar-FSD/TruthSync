import json
import sqlite3
import os
from contextvars import ContextVar
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from functools import lru_cache
from time import perf_counter

from . import demo
from .engine import Knowledge, summarize, DATE

actor = ContextVar("actor", default="system")
SYNC_LIMIT = 100

SCHEMA = """
CREATE TABLE IF NOT EXISTS documents(
 id INTEGER PRIMARY KEY, title TEXT NOT NULL, version INTEGER NOT NULL,
 effective TEXT NOT NULL, expires TEXT, authority TEXT NOT NULL, body TEXT NOT NULL,
 created TEXT NOT NULL, UNIQUE(title, effective)
);
CREATE TABLE IF NOT EXISTS checks(
 id INTEGER PRIMARY KEY, text TEXT NOT NULL, as_of TEXT, status TEXT NOT NULL, result TEXT NOT NULL,
 created TEXT NOT NULL, updated TEXT NOT NULL, elapsed REAL NOT NULL, sample INTEGER NOT NULL DEFAULT 0,
 reviewed INTEGER NOT NULL DEFAULT 0, revision INTEGER NOT NULL DEFAULT 1, previous TEXT
);
CREATE INDEX IF NOT EXISTS by_time ON checks(created DESC);
CREATE INDEX IF NOT EXISTS by_status ON checks(status, reviewed);
CREATE TABLE IF NOT EXISTS events(
 id INTEGER PRIMARY KEY, at TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL,
 check_id INTEGER, snapshot TEXT
);
CREATE INDEX IF NOT EXISTS by_check ON events(check_id);
CREATE TABLE IF NOT EXISTS clock(day TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs(
 id INTEGER PRIMARY KEY, doc_id INTEGER, created TEXT NOT NULL, day TEXT NOT NULL,
 state TEXT NOT NULL, scanned INTEGER DEFAULT 0, valid INTEGER DEFAULT 0, conflicts INTEGER DEFAULT 0
);
CREATE TABLE IF NOT EXISTS actors(event_id INTEGER PRIMARY KEY, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications(run_id INTEGER PRIMARY KEY, attempts INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS changes(
 run_id INTEGER NOT NULL, check_id INTEGER NOT NULL, prior TEXT NOT NULL, verdict TEXT NOT NULL,
 PRIMARY KEY(run_id,check_id)
);
"""


def now():
    return datetime.now(timezone.utc)


def today():
    return now().date().isoformat()


@contextmanager
def connection(path):
    if str(path).startswith(("postgres://", "postgresql://")):
        from .postgres import Postgres

        db = Postgres(path)
    else:
        temporary = str(path).startswith("file:guest-")
        db = sqlite3.connect(path, timeout=30, uri=temporary)
        if temporary:
            db.execute("PRAGMA max_page_count=512")  # 2 MiB per guest with 4 KiB SQLite pages.
        db.row_factory = sqlite3.Row
    try:
        with db:
            yield db
    except sqlite3.OperationalError as exc:
        if getattr(exc, "sqlite_errorcode", None) == sqlite3.SQLITE_FULL and str(path).startswith(
            "file:guest-"
        ):
            raise ValueError(
                "Session storage is full. Export your results and start a new workspace."
            ) from None
        raise
    finally:
        db.close()


def log(db, action, detail, check_id=None, snapshot=None, at=None):
    event = db.execute(
        "INSERT INTO events(at,action,detail,check_id,snapshot) VALUES(?,?,?,?,?) RETURNING id",
        (at or now().isoformat(), action, detail, check_id, json.dumps(snapshot) if snapshot else None),
    ).fetchone()[0]
    db.execute("INSERT INTO actors VALUES(?,?)", (event, actor.get()))


@lru_cache(maxsize=6)
def index_for(path, generation):
    with connection(path) as db:
        return Knowledge(
            db.execute("SELECT * FROM documents WHERE id<=? ORDER BY id DESC", (generation,))
        )


def index(db, path):
    generation = db.execute("SELECT coalesce(max(id),0) FROM documents").fetchone()[0]
    return index_for(path, generation)


def analyze(kb, text, day):
    start = perf_counter()
    result = kb.verify(text, day)
    return result, round((perf_counter() - start) * 1000, 4)


def save_check(db, text, as_of, result, ms, sample_time=None):
    at = sample_time or now().isoformat()
    key = db.execute(
        """INSERT INTO checks(text,as_of,status,result,created,updated,elapsed,sample)
                        VALUES (?,?,?,?,?,?,?,?) RETURNING id""",
        (text, as_of, result["status"], json.dumps(result), at, at, ms, int(bool(sample_time))),
    ).fetchone()[0]
    log(db, "Sample verified" if sample_time else "Response verified", text, key, result, at)
    return dict(
        id=key,
        text=text,
        as_of=as_of,
        created=at,
        updated=at,
        elapsed=ms,
        revision=1,
        reviewed=False,
        sample=bool(sample_time),
        previous=None,
        **result,
    )


def initialize(path, seed):
    with connection(path) as db:
        db.execute("PRAGMA journal_mode=WAL")
        db.executescript(SCHEMA)
        db.execute("BEGIN IMMEDIATE")
        if db.execute("SELECT day FROM clock").fetchone():
            return
        db.execute("INSERT INTO clock VALUES(?)", (today(),))
        if seed:
            for title, start, authority, body in demo.SOURCES:
                insert_doc(db, title, start, None, authority, body, start + "T00:00:00+00:00")
            kb = Knowledge(db.execute("SELECT * FROM documents"))
            for text, at in demo.samples(now()):
                result, ms = analyze(kb, text, today())
                save_check(db, text, None, result, ms, at.isoformat())


def insert_doc(db, title, effective, expires, authority, body, at=None):
    previous = db.execute(
        "SELECT * FROM documents WHERE lower(title)=lower(?) ORDER BY version DESC LIMIT 1", (title,)
    ).fetchone()
    if previous:
        title = previous["title"]
        if previous["effective"] >= effective:
            raise ValueError("A new version must take effect after the latest version of this title.")
    version = previous["version"] + 1 if previous else 1
    created = at or now().isoformat()
    key = db.execute(
        """INSERT INTO documents(title,version,effective,expires,authority,body,created)
                        VALUES (?,?,?,?,?,?,?) RETURNING id""",
        (title, version, effective, expires, authority, body, created),
    ).fetchone()[0]
    log(db, "Document published", f"{title} v{version} · effective {effective}", at=created)
    return key


def revise(db, row, text, result, ms, action, reviewed=False):
    previous = row["status"]
    db.execute(
        """UPDATE checks SET text=?, status=?, result=?, updated=?, elapsed=?, reviewed=?,
                  revision=revision+1, previous=? WHERE id=?""",
        (
            text,
            result["status"],
            json.dumps(result),
            now().isoformat(),
            ms,
            int(reviewed),
            previous,
            row["id"],
        ),
    )
    log(db, action, f"{previous} → {result['status']} · {text}", row["id"], result)


def queue(db, doc_id, day):
    return db.execute(
        "INSERT INTO runs(doc_id,created,day,state) VALUES(?,?,?,'queued') RETURNING id",
        (doc_id, now().isoformat(), day),
    ).fetchone()[0]


def evidence(result):
    return [(c["status"], c["citations"], c["correction"], c["conflict"]) for c in result["claims"]]


def new_conflicts(kb, previous, day, old_day):
    def facts(pairs):
        return {tuple(sorted((c["title"], c["quote"]) for c in pair)) for pair in pairs}

    return len(facts(kb.conflicts(day)) - facts(previous.conflicts(old_day)))


def dispatch(db, kb, day, doc_id=None, old_day=None):
    run_id = queue(db, doc_id, day)
    previous = Knowledge([d for d in kb.docs if d["id"] != doc_id]) if doc_id else kb
    conflicts = new_conflicts(kb, previous, day, old_day or day)
    db.execute("UPDATE runs SET conflicts=? WHERE id=?", (conflicts, run_id))
    if db.execute("SELECT count(*) FROM checks").fetchone()[0] > SYNC_LIMIT:
        return run_id, None
    return run_id, recheck(db, kb, day, live_only=not doc_id, run_id=run_id)


def pending(db):
    return db.execute("SELECT * FROM runs WHERE state='queued' ORDER BY id LIMIT 1").fetchone()


def process_pending(path):
    with connection(path) as db:
        run = pending(db)
        if not run:
            return
        kb = index(db, path)
        # No write lock during inference. Reviews and publications wait for this run.
        memo = {}
        sql = "SELECT DISTINCT text,as_of FROM checks WHERE created<=?"
        if not run["doc_id"]:
            sql += " AND as_of IS NULL"
        for row in db.execute(sql, (run["created"],)):
            key = row["text"], row["as_of"] or run["day"]
            if key not in memo:
                memo[key] = analyze(kb, *key)
        db.execute("BEGIN IMMEDIATE")
        current = pending(db)
        if current and current["id"] == run["id"]:
            recheck(db, kb, run["day"], live_only=not run["doc_id"], run_id=run["id"], memo=memo)


def recheck(db, kb, day, live_only=False, run_id=None, memo=None):
    changed = scanned = valid = 0
    query = "SELECT * FROM checks" + (" WHERE as_of IS NULL" if live_only else "")
    if memo is None:
        memo = {}
    if run_id:
        query += (" AND " if live_only else " WHERE ") + "created<=(SELECT created FROM runs WHERE id=?)"
    for row in db.execute(query, (run_id,) if run_id else ()):
        before = json.loads(row["result"])
        key = (row["text"], row["as_of"] or day)
        if key not in memo:
            memo[key] = analyze(kb, *key)
        result, ms = memo[key]
        scanned += 1
        valid += int(row["status"] == result["status"] == "verified")
        if evidence(result) != evidence(before):
            if run_id:
                db.execute(
                    "INSERT INTO changes VALUES(?,?,?,?)",
                    (run_id, row["id"], row["status"], result["status"]),
                )
            revise(db, row, row["text"], result, ms, "Automatically rechecked")
            changed += 1
    if run_id:
        db.execute(
            "UPDATE runs SET state='complete',scanned=?,valid=? WHERE id=?", (scanned, valid, run_id)
        )
        if os.getenv("TRUTHSYNC_WEBHOOK"):
            db.execute("INSERT INTO notifications(run_id) VALUES(?)", (run_id,))
    log(db, "Re-verification complete", f"{changed} responses changed")
    return changed


def roll_clock(path):
    day = today()
    with connection(path) as db:
        if db.execute("SELECT day FROM clock").fetchone()[0] == day:
            return
        db.execute("BEGIN IMMEDIATE")
        old = db.execute("SELECT day FROM clock").fetchone()[0]
        if old == day or pending(db):
            return
        db.execute("UPDATE clock SET day=?", (day,))
        if db.execute(
            """SELECT 1 FROM documents WHERE (effective>? AND effective<=?)
                         OR (expires>? AND expires<=?)""",
            (old, day, old, day),
        ).fetchone():
            dispatch(db, index(db, path), day, old_day=old)


def details(row):
    data = dict(row)
    claims = json.loads(data.pop("result"))["claims"]
    for c in claims:
        if "explicit_date" not in c and c["correction"] and DATE.search(c["text"]):
            c["correction"] = f"As of {c['day']}, " + c["correction"]
    data.update(summarize(claims))
    return data


def impact(db, doc_id=None):
    where = "WHERE doc_id=?" if doc_id else ""
    run = db.execute(
        f"SELECT * FROM runs {where} ORDER BY id DESC LIMIT 1", (doc_id,) if doc_id else ()
    ).fetchone()
    if not run:
        return None
    rows = db.execute(
        """SELECT c.check_id,c.prior,c.verdict,k.text,k.reviewed,k.status
                         FROM changes c JOIN checks k ON c.check_id=k.id WHERE c.run_id=?
                         ORDER BY c.check_id DESC""",
        (run["id"],),
    ).fetchall()
    return dict(
        run,
        changed=len(rows),
        affected=sum(r["prior"] == "verified" and r["verdict"] != "verified" for r in rows),
        outdated=sum(r["prior"] != "outdated" and r["verdict"] == "outdated" for r in rows),
        pending=sum(not r["reviewed"] and r["status"] != "verified" for r in rows),
    )


def summary(db, kb, days):
    start = now().date() - timedelta(days=2 * days - 1)
    counts = db.execute(
        """SELECT substr(created,1,10) d,status,count(*) n FROM checks
                           WHERE created>=? GROUP BY d,status""",
        (start.isoformat(),),
    )
    series = {
        (start + timedelta(days=i)).isoformat(): dict(
            verified=0, outdated=0, contradiction=0, unsupported=0
        )
        for i in range(2 * days)
    }
    for row in counts:
        if row["d"] in series:
            series[row["d"]][row["status"]] = row["n"]
    totals = db.execute("""SELECT count(*) total, sum(CASE WHEN status!='verified' AND reviewed=0 THEN 1 ELSE 0 END) pending,
                           avg(CASE WHEN sample=0 THEN elapsed END) latency FROM checks""").fetchone()
    counts = db.execute("""SELECT
        count(DISTINCT CASE WHEN action='Automatically rechecked' AND detail LIKE '%→ outdated%' AND detail NOT LIKE 'outdated →%' THEN check_id END) flagged,
        sum(CASE WHEN action='Correction approved' AND detail LIKE 'outdated → verified%' THEN 1 ELSE 0 END) corrected
        FROM events""").fetchone()
    return dict(
        series=series,
        today=today(),
        total=totals["total"],
        pending=totals["pending"] or 0,
        latency=totals["latency"],
        flagged=counts["flagged"] or 0,
        corrected=counts["corrected"] or 0,
        latest=impact(db),
        documents=[{k: v for k, v in d.items() if k != "body"} for d in kb.docs],
        conflicts=kb.conflicts(today()),
    )

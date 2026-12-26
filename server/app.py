import asyncio
import csv
import difflib
import io
import json
import os
import secrets
import logging
from time import perf_counter
from contextlib import asynccontextmanager, suppress
from datetime import date, timedelta
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from pypdf import PdfReader
from starlette.concurrency import run_in_threadpool
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.trustedhost import TrustedHostMiddleware

from . import store, chat, access, ocr, sessions
from .engine import DATE, Knowledge, split

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.getenv("TRUTHSYNC_DATA", ROOT / "data"))
PUBLIC = os.getenv("TRUTHSYNC_PUBLIC_DEMO") == "1"
DEMO_ORIGIN = os.getenv("TRUTHSYNC_DEMO_ORIGIN") if PUBLIC else None
if DEMO_ORIGIN:
    parsed = urlparse(DEMO_ORIGIN)
    if parsed.scheme != "https" or not parsed.hostname or DEMO_ORIGIN != "https://" + parsed.hostname:
        raise RuntimeError("TRUTHSYNC_DEMO_ORIGIN must be a single HTTPS origin without a path.")
SPACES = ("demo",) if PUBLIC else ("demo", "workspace")
LOG = logging.getLogger("uvicorn.error")
KEY = os.getenv("TRUTHSYNC_KEY")
VERIFY_KEY = os.getenv("TRUTHSYNC_VERIFY_KEY")
if VERIFY_KEY and (not KEY or VERIFY_KEY == KEY):
    raise RuntimeError("Configure a separate TRUTHSYNC_KEY before enabling TRUTHSYNC_VERIFY_KEY.")
USERS = access.users(KEY, VERIFY_KEY)
HOSTS = ["localhost", "127.0.0.1", "testserver"]
if KEY or USERS or PUBLIC:
    HOSTS.extend(h for h in (os.getenv("TRUTHSYNC_HOST"), os.getenv("RENDER_EXTERNAL_HOSTNAME")) if h)

Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=8000)]
Status = Literal["verified", "outdated", "contradiction", "unsupported"]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Verification(Input):
    text: Text
    as_of: date | None = None


class Batch(Input):
    responses: list[Text] = Field(min_length=1, max_length=100)
    as_of: date | None = None


class Prompt(Input):
    question: Text
    external: bool = False


class Document(Input):
    title: str = Field(min_length=1, max_length=120)
    effective: date
    expires: date | None = None
    authority: Literal["Official", "Standard", "Reference"]
    body: str = Field(min_length=1, max_length=100000)


class Review(Input):
    revision: int
    correction: Text | None = None


def file_for(space):
    if PUBLIC:
        if space != "demo":
            raise HTTPException(403, "Sample access only.")
        return DATA / "public-samples.db"
    if space == "workspace" and os.getenv("TRUTHSYNC_DATABASE_URL"):
        url = os.environ["TRUTHSYNC_DATABASE_URL"]
        if not url.startswith(("postgres://", "postgresql://")):
            raise RuntimeError("Expected a PostgreSQL URL")
        return url
    return DATA / (space + ".db")


async def schedule():
    while True:
        await asyncio.sleep(3)
        if PUBLIC:
            sessions.sweep()
        for space in SPACES:
            try:
                path = file_for(space)
                await run_in_threadpool(store.roll_clock, path)
                await run_in_threadpool(store.process_pending, path)
                if space == "workspace" and os.getenv("TRUTHSYNC_WEBHOOK"):
                    await run_in_threadpool(access.notify, path, os.environ["TRUTHSYNC_WEBHOOK"])
            except Exception as exc:
                LOG.error(json.dumps(dict(task="maintenance", space=space, error=type(exc).__name__)))


@asynccontextmanager
async def lifespan(_):
    if PUBLIC:
        from anyio.to_thread import current_default_thread_limiter

        # Bound concurrent model allocations on the 512 MiB demo instance.
        current_default_thread_limiter().total_tokens = 1
    DATA.mkdir(parents=True, exist_ok=True)
    for space in SPACES:
        store.initialize(file_for(space), space == "demo")
        store.roll_clock(file_for(space))
    task = asyncio.create_task(schedule())
    yield
    task.cancel()
    with suppress(asyncio.CancelledError):
        await task
    if PUBLIC:
        sessions.sweep(shutdown=True)


app = FastAPI(
    title="TruthSync", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url="/api/openapi.json"
)
app.add_middleware(TrustedHostMiddleware, allowed_hosts=HOSTS)


@app.middleware("http")
async def protect(request: Request, call_next):
    start = perf_counter()
    route = request.url.path
    if route == "/api/health":
        return JSONResponse({"status": "ok", "demo": PUBLIC})
    if route.startswith("/api/"):
        origin = request.headers.get("origin")
        if origin and origin != DEMO_ORIGIN and urlparse(origin).netloc != request.headers.get("host"):
            return JSONResponse({"detail": "Origin not allowed."}, 403)
        name, role = "local", "admin"
        private = route.startswith("/api/temporary/")
        if not PUBLIC and (private or route == "/api/sessions"):
            return JSONResponse({"detail": "Use the local workspace."}, 404)
        if PUBLIC:
            name = role = "guest" if private else "visitor"
            if route.startswith("/api/workspace") or (
                request.method != "GET"
                and not private
                and route
                not in ("/api/demo/chat", "/api/demo/preview", "/api/sandbox/preview", "/api/sessions")
            ):
                return JSONResponse({"detail": "The sample workspace is read-only."}, 403)
        elif KEY or USERS:
            name, role = access.identity(request, KEY, VERIFY_KEY, USERS)
            if not name:
                return JSONResponse({"detail": "Enter your workspace access key."}, 401)
            if request.method == "POST":
                restricted = route.endswith(("/documents", "/extract"))
                if (restricted and role != "admin") or (
                    route.endswith("/review") and role == "developer"
                ):
                    return JSONResponse({"detail": "Your role cannot perform this action."}, 403)
        elif request.client and request.client.host not in HOSTS + ["::1"]:
            return JSONResponse({"detail": "Local access only. Configure TRUTHSYNC_KEY."}, 403)
        store.actor.set(name)
        request.state.role = role
        if request.method == "POST":
            size = request.headers.get("content-length", "")
            maximum = (65536 if private else 12000) if PUBLIC else 5 * 1024 * 1024
            if not size.isdecimal() or len(size) > 10 or int(size) > maximum:
                return JSONResponse(
                    {"detail": f"Send a Content-Length and at most {maximum} bytes."}, 413
                )
            media = request.headers.get("content-type", "").split(";")[0]
            if media != "application/json" and (PUBLIC or media != "application/pdf"):
                return JSONResponse({"detail": "Unsupported file type."}, 415)
    try:
        if PUBLIC and route.startswith("/api/temporary/"):
            authorization = request.headers.get("authorization", "")
            key = authorization.removeprefix("Bearer ")
            session = sessions.active.get(key) if key != authorization else None
            if not session:
                raise HTTPException(410, "This temporary workspace has ended.")
            # A queued request must not reopen an expired or deleted database.
            async with session.lock:
                if sessions.active.get(key) is not session:
                    raise HTTPException(410, "This temporary workspace has ended.")
                if sessions.expired(session):
                    sessions.discard(key)
                    raise HTTPException(410, "This temporary workspace has ended.")
                if route != "/api/temporary/end":
                    sessions.limit(sessions.traffic, 300)
                    if request.method == "POST":
                        sessions.limit(session.writes, 30)
                request.state.session_key = key
                request.state.uri = session.uri
                response = await call_next(request)
        else:
            response = await call_next(request)
    except HTTPException as exc:
        response = JSONResponse({"detail": exc.detail}, exc.status_code)
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'"
    )
    response.headers["Referrer-Policy"] = "no-referrer"
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
        request_id = secrets.token_hex(8)
        response.headers["X-Request-ID"] = request_id
        LOG.info(
            json.dumps(
                dict(
                    id=request_id,
                    route=getattr(request.scope.get("route"), "path", "unknown"),
                    status=response.status_code,
                    ms=round((perf_counter() - start) * 1000, 2),
                )
            )
        )
    return response


# Only the configured static demo can call the public API cross-origin.
if DEMO_ORIGIN:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=[DEMO_ORIGIN],
        allow_methods=["GET", "POST"],
        allow_headers=["Content-Type", "Authorization"],
    )


@app.exception_handler(ValueError)
async def validation_error(_, error):
    return JSONResponse({"detail": str(error)}, 422)


@app.post("/api/sessions")
async def start_session():
    return sessions.create()


@app.post("/api/temporary/end")
async def end_session(request: Request):
    sessions.discard(request.state.session_key)
    return {"deleted": True}


def database(space: Literal["demo", "workspace", "temporary"], request: Request):
    path = request.state.uri if space == "temporary" else file_for(space)
    store.roll_clock(path)
    return path


DB = Annotated[Path, Depends(database)]


@app.get("/api/{space}/summary")
def summary(path: DB, request: Request, days: int = Query(14, ge=1, le=90)):
    with store.connection(path) as db:
        db.execute("BEGIN")
        return dict(
            store.summary(db, store.index(db, path), days),
            actor=store.actor.get(),
            role=request.state.role,
            external=not PUBLIC
            and bool(os.getenv("TRUTHSYNC_CHAT_URL") and os.getenv("TRUTHSYNC_CHAT_MODEL")),
        )


@app.get("/api/{space}/documents/{doc_id}")
def document(path: DB, doc_id: int):
    with store.connection(path) as db:
        doc = next((d for d in store.index(db, path).docs if d["id"] == doc_id), None)
        if not doc:
            raise HTTPException(404, "Document not found.")
        return doc


def extract_pdf(data):
    if b"%PDF-" not in data[:1024]:
        raise HTTPException(422, "Select a valid PDF file.")
    try:
        pdf = PdfReader(io.BytesIO(data))
        if pdf.is_encrypted or len(pdf.pages) > 100:
            raise HTTPException(422, "Use an unlocked PDF of at most 100 pages.")
        pages = [page.extract_text() or "" for page in pdf.pages]
        scanned = sum(not t.strip() for t in pages)
        if scanned > 10:
            raise HTTPException(422, "Split scanned PDFs into batches of up to ten pages.")
        if scanned:
            ocr.extract(data, pages)
        text = "\n".join(pages).strip()
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "Cannot read this PDF. Try a text file.") from None
    if not text:
        raise HTTPException(422, "No readable text found. Check the scan.")
    if len(text) > 100000:
        raise HTTPException(422, "Split this document into smaller sections.")
    return {"body": text, "ocr_pages": scanned}


@app.post("/api/extract")
async def extract(request: Request):
    return await run_in_threadpool(extract_pdf, await request.body())


@app.post("/api/{space}/documents")
def publish(path: DB, payload: Document):
    if payload.expires and payload.expires <= payload.effective:
        raise ValueError("Expiration must follow the effective date.")
    lines = split(payload.body)
    if not lines or any(len(s) > 1000 for s in lines):
        raise ValueError("Separate the document into statements of up to 1,000 characters.")
    with store.connection(path) as db:
        db.execute("BEGIN IMMEDIATE")
        if store.pending(db):
            raise HTTPException(409, "Re-verification is still in progress. Retry after it finishes.")
        if PUBLIC:
            sessions.check_document(db, payload.title, payload.body, lines)
        doc_id = store.insert_doc(db, **payload.model_dump(mode="json"))
        kb = Knowledge(db.execute("SELECT * FROM documents ORDER BY id DESC"))
        run, changed = store.dispatch(db, kb, store.today(), doc_id)
        return dict(id=doc_id, changed=changed, run=run, queued=changed is None)


@app.get("/api/{space}/impact/{doc_id}")
def compare(path: DB, doc_id: int):
    with store.connection(path) as db:
        kb = store.index(db, path)
        current = next((d for d in kb.docs if d["id"] == doc_id), None)
        if not current:
            raise HTTPException(404, "Document not found.")
        previous = next(
            (
                d
                for d in kb.docs
                if d["title"] == current["title"] and d["version"] == current["version"] - 1
            ),
            None,
        )
        before = (previous["body"] if previous else "").split()
        after = current["body"].split()
        diff = [
            (tag, " ".join(before[a:b]), " ".join(after[c:d]))
            for tag, a, b, c, d in difflib.SequenceMatcher(
                None, before, after, autojunk=True
            ).get_opcodes()
        ]
        report = store.impact(db, doc_id)
        if not report and previous:
            old = Knowledge([d for d in kb.docs if d["id"] != doc_id])
            rows = db.execute(
                "SELECT id,text FROM checks WHERE as_of IS NULL ORDER BY id DESC LIMIT 100"
            ).fetchall()
            day = current["effective"]
            replay = []
            for row in rows:
                a = old.verify(row["text"], day)["status"]
                b = kb.verify(row["text"], day)["status"]
                replay.append(dict(row, prior=a, verdict=b))
            changed = [r for r in replay if r["prior"] != r["verdict"]]
            report = dict(
                state="preview",
                day=day,
                scanned=len(rows),
                changed=len(changed),
                valid=sum(r["prior"] == r["verdict"] == "verified" for r in replay),
                affected=sum(r["prior"] == "verified" for r in changed),
                outdated=sum(r["verdict"] == "outdated" for r in changed),
                conflicts=store.new_conflicts(kb, old, day, day),
                rows=changed,
            )
        return dict(previous=previous, current=current, diff=diff, report=report)


def verify_many(path, responses, as_of):
    pinned = as_of.isoformat() if as_of else None
    with store.connection(path) as db:
        if PUBLIC:
            sessions.check_answers(responses, db)
        kb = store.index(db, path)
        results = [store.analyze(kb, text, pinned or store.today()) for text in responses]
        db.execute("BEGIN IMMEDIATE")
        if store.index(db, path).docs != kb.docs:
            raise HTTPException(409, "Sources changed. Please verify again.")
        return [
            store.save_check(db, text, pinned, result, ms)
            for text, (result, ms) in zip(responses, results)
        ]


@app.post("/api/{space}/verify")
def verify(path: DB, payload: Verification):
    return verify_many(path, [payload.text], payload.as_of)[0]


@app.post("/api/sandbox/preview")
def sandbox_preview(payload: Verification):
    return preview(file_for("demo"), payload)


@app.post("/api/{space}/chat")
def playground(path: DB, payload: Prompt):
    if PUBLIC and payload.external:
        raise HTTPException(403, "Use the sample chatbot in this demo.")
    text = chat.answer(payload.question, payload.external)
    return dict(text=text, result=preview(path, Verification(text=text)))


@app.post("/api/{space}/preview")
def preview(path: DB, payload: Verification):
    if PUBLIC:
        sessions.check_answers([payload.text])
    with store.connection(path) as db:
        kb = store.index(db, path)
    result, elapsed = store.analyze(
        kb, payload.text, payload.as_of.isoformat() if payload.as_of else store.today()
    )
    return dict(result, elapsed=elapsed)


@app.post("/api/{space}/batch")
def batch(path: DB, payload: Batch):
    return verify_many(path, payload.responses, payload.as_of)


@app.get("/api/{space}/checks/{check_id}")
def check(path: DB, check_id: int):
    with store.connection(path) as db:
        row = db.execute("SELECT * FROM checks WHERE id=?", (check_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Verification not found.")
        return store.details(row)


@app.post("/api/{space}/checks/{check_id}/review")
def review(path: DB, check_id: int, payload: Review):
    with store.connection(path) as db:
        db.execute("BEGIN IMMEDIATE")
        if store.pending(db):
            raise HTTPException(409, "Wait for re-verification before reviewing.")
        row = db.execute("SELECT * FROM checks WHERE id=?", (check_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Verification not found.")
        if row["revision"] != payload.revision or row["reviewed"] or row["status"] == "verified":
            raise HTTPException(409, "The verification has changed. Reopen it before reviewing.")
        if payload.correction:
            if PUBLIC:
                sessions.check_answers([payload.correction])
            kb = store.index(db, path)
            result, ms = store.analyze(kb, payload.correction, row["as_of"] or store.today())
            prior = json.loads(row["result"])["claims"]
            for i, claim in enumerate(prior):
                if DATE.search(claim["text"]) and (
                    i >= len(result["claims"])
                    or not result["claims"][i]["explicit_date"]
                    or result["claims"][i]["day"] != claim["day"]
                ):
                    raise ValueError("Keep the original historical date on each corrected claim.")
            if result["status"] != "verified":
                raise ValueError(
                    "The correction still has unverified claims. Check the evidence and edit it."
                )
            store.revise(db, row, payload.correction, result, ms, "Correction approved", True)
        else:
            db.execute("UPDATE checks SET reviewed=1, revision=revision+1 WHERE id=?", (check_id,))
            store.log(db, "Marked reviewed", row["text"], check_id)
        return store.details(db.execute("SELECT * FROM checks WHERE id=?", (check_id,)).fetchone())


def safe_cell(value):
    text = "" if value is None else str(value)
    return "'" + text if text.lstrip().startswith(("=", "+", "-", "@")) else text


def csv_report(rows):
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(
        [
            "ID",
            "Response",
            "Created UTC",
            "Updated UTC",
            "As of",
            "Claim",
            "Status",
            "Evidence %",
            "Correction",
            "Citations",
            "Reviewed",
            "Verification ms",
        ]
    )
    for row in rows:
        for c in store.details(row)["claims"]:
            citations = " | ".join(
                f"{s['title']} v{s['version']} ({s['effective']}) §{s['sentence']} {s['quote']}"
                for s in c["citations"]
            )
            writer.writerow(
                map(
                    safe_cell,
                    [
                        row["id"],
                        row["text"],
                        row["created"],
                        row["updated"],
                        c["day"],
                        c["text"],
                        c["status"],
                        c["confidence"],
                        c["correction"],
                        citations,
                        row["reviewed"],
                        row["elapsed"],
                    ],
                )
            )
    return Response(
        "\ufeff" + out.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=truthsync.csv"},
    )


@app.get("/api/{space}/checks")
def checks(
    path: DB,
    q: str = Query("", max_length=200),
    status: Status | None = None,
    pending: bool = False,
    days: int | None = Query(None, ge=1, le=90),
    changed: bool = False,
    run: int | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    export: bool = False,
):
    filters = ["instr(lower(text),lower(?))>0"]
    args = [q]
    if status:
        filters.append("status=?")
        args.append(status)
    if pending:
        filters.append("reviewed=0 AND status!='verified'")
    if changed:
        filters.append("previous IS NOT NULL")
    if run is not None:
        filters.append("id IN (SELECT check_id FROM changes WHERE run_id=?)")
        args.append(run)
    if days:
        filters.append("created>=?")
        args.append((store.now().date() - timedelta(days=days - 1)).isoformat())
    base = " FROM checks WHERE " + " AND ".join(filters)
    order = " ORDER BY updated DESC, id DESC" if changed else " ORDER BY created DESC, id DESC"
    if pending:
        order = """ ORDER BY CASE status WHEN 'contradiction' THEN 0 WHEN 'outdated' THEN 1 ELSE 2 END,
                  count(*) OVER (PARTITION BY text) DESC,updated DESC,id DESC"""
    with store.connection(path) as db:
        if export:
            return csv_report(db.execute("SELECT *" + base + order, args))
        count = db.execute("SELECT count(*)" + base, args).fetchone()[0]
        rows = db.execute("SELECT *" + base + order + " LIMIT ? OFFSET ?", [*args, limit, offset])
        return dict(total=count, rows=[store.details(r) for r in rows])


@app.get("/api/{space}/events")
def events(path: DB, check_id: int | None = None, offset: int = Query(0, ge=0)):
    clause, args = (" WHERE check_id=?", [check_id]) if check_id else ("", [])
    with store.connection(path) as db:
        rows = db.execute(
            "SELECT *, (SELECT name FROM actors WHERE event_id=events.id) AS actor FROM events"
            + clause
            + " ORDER BY at DESC, id DESC LIMIT 31 OFFSET ?",
            [*args, offset],
        ).fetchall()
        return dict(
            more=len(rows) > 30,
            rows=[
                dict(r, snapshot=json.loads(r["snapshot"]) if r["snapshot"] else None) for r in rows[:30]
            ],
        )


@app.get("/api/benchmarks")
def benchmarks():
    report = ROOT / "evaluation/results.json"
    return json.loads(report.read_text(encoding="utf-8")) if report.exists() else None


@app.get("/api/scenario")
def scenario(topic: Literal["refund", "shipping", "leave", "spanish"] = "refund"):
    from .demo import SOURCES

    if topic == "spanish":
        sources = [
            ("Devoluciones", day, "Official", f"El plazo de devolución es de {n} días.")
            for day, n in [("2026-01-01", 30), ("2026-12-01", 15)]
        ]
    else:
        i = {"refund": 0, "shipping": 2, "leave": 4}[topic]
        sources = SOURCES[i : i + 2]
    claim = split(sources[0][3])[0]

    with store.connection(":memory:") as db:
        db.executescript(store.SCHEMA)

        def add(source):
            title, start, authority, body = source
            store.insert_doc(db, title, start, None, authority, body)
            return Knowledge(db.execute("SELECT * FROM documents"))

        initial = add(sources[0])
        before = store.save_check(db, claim, None, *store.analyze(initial, claim, "2026-01-15"))
        store.save_check(db, claim, "2026-01-15", *store.analyze(initial, claim, "2026-01-15"))
        updated = add(sources[1])
        changed = store.recheck(db, updated, "2026-12-01")
        after, pinned = [store.details(r) for r in db.execute("SELECT * FROM checks ORDER BY id")]
        corrected = updated.verify(after["claims"][0]["correction"], "2026-12-01")
        return dict(before=before, after=after, pinned=pinned, changed=changed, corrected=corrected)


if (ROOT / "dist").is_dir():
    app.mount("/", StaticFiles(directory=ROOT / "dist", html=True))

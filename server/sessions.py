"""Short-lived visitor databases for the single-process public demo."""

import asyncio
import secrets
import sqlite3
from collections import deque
from time import monotonic

from fastapi import HTTPException

from . import store
from .engine import Knowledge, claims, embed, infer, split

LIFETIME = 30 * 60
MAX_ACTIVE = 12


class Session:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.writes = deque()
        self.deadline = monotonic() + LIFETIME
        # Only the keeper holds the database between requests. No bearer token in its name.
        self.uri = f"file:guest-{secrets.token_hex(16)}?mode=memory&cache=shared"
        self.keeper = sqlite3.connect(self.uri, uri=True)
        self.keeper.executescript(store.SCHEMA)
        self.keeper.execute("INSERT INTO clock VALUES(?)", (store.today(),))
        self.keeper.commit()


# Registry and keepers are only touched on the event loop. Model work uses the thread pool.
active: dict[str, Session] = {}
starts = deque()
traffic = deque()


def limit(window, maximum):
    now = monotonic()
    while window and window[0] <= now - 60:
        window.popleft()
    if len(window) >= maximum:
        raise HTTPException(429, "The demo is busy. Please retry in a minute.")
    window.append(now)


def create():
    sweep()
    if len(active) >= MAX_ACTIVE:
        raise HTTPException(503, "All temporary workspaces are busy. Please try again later.")
    limit(starts, 12)
    token = secrets.token_urlsafe(32)
    active[token] = Session()
    return {"token": token, "lifetime": LIFETIME}


def discard(token):
    session = active.pop(token)
    session.keeper.close()
    # These bounded caches also hold original text or evidence, not just model scores.
    store.index_for.cache_clear()
    Knowledge.conflicts.cache_clear()
    embed.cache_clear()
    infer.cache_clear()


def expired(session):
    return monotonic() >= session.deadline


def sweep(*, shutdown=False):
    for token, session in list(active.items()):
        if shutdown or (expired(session) and not session.lock.locked()):
            discard(token)


def check_document(db, title, body, lines):
    if any(ord(c) < 32 and c not in "\r\n\t" for c in title + body):
        raise ValueError("Use plain text without binary data.")
    if len(body) > 8000 or len(lines) > 40:
        raise ValueError("Use up to 8,000 characters and 40 statements per document.")
    docs = db.execute("SELECT body FROM documents").fetchall()
    if len(docs) >= 6 or sum(len(split(d[0])) for d in docs) + len(lines) > 80:
        raise ValueError("This session allows 6 document versions and 80 statements in total.")


def check_answers(responses, db=None):
    if len(responses) > 10:
        raise ValueError("Check up to 10 answers per batch.")
    for text in responses:
        if len(text) > 2000 or len(claims(text)) > 5:
            raise ValueError("Use up to 2,000 characters and 5 claims per answer.")
    if db is not None and db.execute("SELECT count(*) FROM checks").fetchone()[0] + len(responses) > 25:
        raise ValueError(
            "This session allows 25 saved answers. Export your results before starting over."
        )

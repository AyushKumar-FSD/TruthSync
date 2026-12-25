import json
import os
import secrets
from urllib.parse import urlsplit

import httpx

from . import store


def users(admin, key):
    people = json.loads(os.getenv("TRUTHSYNC_USERS") or "{}")
    tokens = {admin, key}
    for name, account in people.items():
        token = account["token"]
        if not name.strip() or account["role"] not in ("admin", "reviewer", "developer"):
            raise RuntimeError("Invalid TruthSync identity or role")
        if not isinstance(token, str) or len(token) < 24 or token in tokens:
            raise RuntimeError("Provide distinct named access tokens of at least 24 characters")
        tokens.add(token)
    return people


def identity(request, admin, key, people):
    provided = request.headers.get("authorization", "").encode()

    def match(token):
        return token and secrets.compare_digest(provided, ("Bearer " + token).encode())

    if match(admin):
        return "owner", "admin"
    if (
        match(key)
        and request.method == "POST"
        and request.url.path in ("/api/workspace/verify", "/api/workspace/batch")
    ):
        return "chatbot", "verifier"
    for name, account in people.items():
        if match(account["token"]):
            return name, account["role"]
    return None, None


def notify(path, url):
    if urlsplit(url).scheme != "https" or not urlsplit(url).hostname:
        raise ValueError("The webhook must use HTTPS")
    with store.connection(path) as db:
        row = db.execute("""SELECT r.id, r.doc_id,r.day,r.scanned,r.valid,r.conflicts,
               (SELECT count(*) FROM changes WHERE run_id=r.id) AS changed
               FROM runs r JOIN notifications n ON n.run_id=r.id WHERE n.attempts<3 ORDER BY r.id LIMIT 1""").fetchone()
        if not row:
            return
        try:
            httpx.post(url, json=dict(row, event="recheck.complete"), timeout=5).raise_for_status()
        except httpx.HTTPError:
            db.execute("UPDATE notifications SET attempts=attempts+1 WHERE run_id=?", (row["id"],))
            raise
        db.execute("DELETE FROM notifications WHERE run_id=?", (row["id"],))

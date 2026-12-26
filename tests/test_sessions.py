import sqlite3
import tempfile
import unittest
from collections import deque
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient

from server import app, sessions

BASE = "/api/temporary/"
RULE = "Library books can be borrowed for 21 days."
DOC = {"title": "Library rules", "effective": "2025-01-01", "authority": "Official", "body": RULE}


class VisitorSessions(unittest.TestCase):
    def setUp(self):
        folder = self.enterContext(tempfile.TemporaryDirectory())
        self.enterContext(patch.object(app, "DATA", Path(folder)))
        self.enterContext(patch.object(app, "PUBLIC", True))
        self.enterContext(patch.object(app, "SPACES", ("demo",)))
        self.enterContext(patch.object(sessions, "starts", deque()))
        self.client = self.enterContext(TestClient(app.app))

    def start(self):
        response = self.client.post("/api/sessions", json={})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["cache-control"], "no-store")
        token = response.json()["token"]
        return {"Authorization": "Bearer " + token}

    def test_isolated_uploads_checks_exports_and_deletion(self):
        first, second = self.start(), self.start()
        self.assertNotEqual(first, second)
        client = self.client
        self.assertEqual(client.get(BASE + "summary").status_code, 410)
        self.assertEqual(client.get(BASE + "summary", headers=first).json()["role"], "guest")
        for headers, days in ((first, "21"), (second, "14")):
            doc = dict(DOC, body=RULE.replace("21", days))
            response = client.post(BASE + "documents", headers=headers, json=doc)
            self.assertEqual(response.status_code, 200, response.text)
            self.assertEqual(response.json()["id"], 1)
            self.assertEqual(
                client.get(BASE + "documents/1", headers=headers).json()["body"], doc["body"]
            )
        client.post(BASE + "verify", headers=first, json={"text": RULE}).raise_for_status()
        self.assertEqual(client.get(BASE + "checks/1", headers=second).status_code, 404)
        for route in ("summary", "events", "checks", "checks?export=true"):
            self.assertNotIn(RULE, client.get(BASE + route, headers=second).text)
        self.assertIn(RULE, client.get(BASE + "checks?export=true", headers=first).text)
        self.assertEqual(client.post("/api/demo/documents", headers=first, json=DOC).status_code, 403)
        self.assertEqual(client.get("/api/workspace/summary", headers=first).status_code, 403)
        self.assertEqual(
            client.post(
                BASE + "chat", headers=first, json={"question": "?", "external": True}
            ).status_code,
            403,
        )
        client.post(BASE + "end", headers=first, json={}).raise_for_status()
        self.assertEqual(client.get(BASE + "documents/1", headers=first).status_code, 410)
        self.assertEqual(client.get(BASE + "documents/1", headers=second).status_code, 200)
        self.assertFalse(list(app.DATA.glob("*guest*")))

    def test_expiry_closes_database_and_revokes_bearer(self):
        headers = self.start()
        session = next(iter(sessions.active.values()))
        with patch.object(sessions, "monotonic", return_value=session.deadline + 1):
            self.assertEqual(self.client.get(BASE + "summary", headers=headers).status_code, 410)

        self.assertFalse(sessions.active)
        with sqlite3.connect(session.uri, uri=True) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM sqlite_master").fetchone()[0], 0)
        db.close()

    def test_idle_session_is_purged_without_another_request(self):
        self.start()
        with patch.object(sessions, "expired", return_value=True):
            self.client.portal.call(sessions.sweep)
        self.assertFalse(sessions.active)

    def test_rate_limit_does_not_block_deletion(self):
        headers = self.start()
        session = next(iter(sessions.active.values()))
        session.writes.extend([sessions.monotonic()] * 30)
        response = self.client.post(BASE + "verify", headers=headers, json={"text": RULE})
        self.assertEqual(response.status_code, 429)
        self.client.post(BASE + "end", headers=headers, json={}).raise_for_status()
        self.assertFalse(sessions.active)

    def test_limits_and_origin(self):
        headers = self.start()
        client = self.client
        self.assertEqual(
            client.post(
                "/api/sessions", json={}, headers={"Origin": "https://elsewhere.example"}
            ).status_code,
            403,
        )
        for bad in ("." * 8001, "a. " * 41, "a\x00b"):
            self.assertEqual(
                client.post(BASE + "documents", headers=headers, json=dict(DOC, body=bad)).status_code,
                422,
            )
        self.assertEqual(
            client.post(
                BASE + "documents", headers=headers, json=dict(DOC, body="x" * 66000)
            ).status_code,
            413,
        )
        self.assertEqual(
            client.post(BASE + "batch", headers=headers, json={"responses": [RULE] * 11}).status_code,
            422,
        )
        self.assertEqual(
            client.post(BASE + "verify", headers=headers, json={"text": (RULE + " ") * 6}).status_code,
            422,
        )
        self.assertEqual(client.get(BASE + "summary", headers=headers).json()["total"], 0)
        with patch.object(sessions, "MAX_ACTIVE", 1):
            self.assertEqual(client.post("/api/sessions", json={}).status_code, 503)
        for _ in range(2):
            client.post(
                BASE + "batch", headers=headers, json={"responses": [RULE] * 10}
            ).raise_for_status()
        self.assertEqual(
            client.post(BASE + "batch", headers=headers, json={"responses": [RULE] * 6}).status_code,
            422,
        )
        self.assertEqual(client.get(BASE + "summary", headers=headers).json()["total"], 20)

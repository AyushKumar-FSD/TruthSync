"""Run with TRUTHSYNC_TEST_DATABASE pointing at a dedicated empty test database."""

import os
import unittest
import tempfile
from pathlib import Path
from unittest.mock import patch
from fastapi.testclient import TestClient
from server import app, store, demo


@unittest.skipUnless(os.getenv("TRUTHSYNC_TEST_DATABASE"), "Set an empty PostgreSQL test database")
class PostgresTest(unittest.TestCase):
    def test_workspace(self):
        url = os.environ["TRUTHSYNC_TEST_DATABASE"]
        self.assertTrue(url.startswith(("postgresql://", "postgres://")))
        with store.connection(url) as db:
            self.assertIsNone(
                db.execute("SELECT to_regclass('documents')").fetchone()[0],
                "Test database must be empty",
            )
        with (
            tempfile.TemporaryDirectory() as folder,
            patch.object(app, "DATA", Path(folder)),
            patch.dict(os.environ, TRUTHSYNC_DATABASE_URL=url),
            patch.object(store, "today", return_value="2026-12-24"),
            TestClient(app.app, client=("127.0.0.1", 5000)) as client,
        ):

            def publish(text, date):
                r = client.post(
                    "/api/workspace/documents",
                    json=dict(title="Refund", authority="Official", effective=date, body=text),
                )
                self.assertEqual(r.status_code, 200, r.text)
                return r.json()

            publish(demo.OLD[0], "2026-01-01")
            client.post("/api/workspace/verify", json=dict(text=demo.OLD[0])).raise_for_status()
            self.assertEqual(publish(demo.GOOD[0], "2026-12-01")["changed"], 1)
            self.assertEqual(
                client.get("/api/workspace/checks?pending=true&q=refund").json()["total"], 1
            )
            r = client.post(
                "/api/workspace/checks/1/review", json=dict(revision=2, correction=demo.GOOD[0])
            )
            self.assertEqual(r.json()["status"], "verified")
            self.assertEqual(client.get("/api/workspace/summary").json()["corrected"], 1)
            self.assertEqual(client.get("/api/workspace/events").json()["rows"][0]["actor"], "local")

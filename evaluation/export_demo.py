"""Create the static site's sample results using only a fresh, disposable demo database."""

import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient


def export():
    for name in list(os.environ):
        if name.startswith("TRUTHSYNC_"):
            del os.environ[name]
    with tempfile.TemporaryDirectory() as temp:
        os.environ.update(TRUTHSYNC_PUBLIC_DEMO="1", TRUTHSYNC_DATA=temp)
        from server import app, chat, demo, store

        assert app.PUBLIC and app.DATA == Path(temp)
        now = datetime(2026, 12, 24, 16, tzinfo=timezone.utc)
        with patch.object(store, "now", return_value=now), TestClient(app.app) as client:

            def get(path):
                return client.get("/api/" + path).raise_for_status().json()

            def post(path, **body):
                result = client.post("/api/demo/" + path, json=body).raise_for_status().json()
                result.get("result", result).pop("elapsed", None)
                return result

            summary = get("demo/summary?days=30")
            assert summary["role"] == "visitor" and not summary["external"]
            data = {"summary": summary}
            for doc in summary["documents"]:
                for kind in ("documents", "impact"):
                    key = f"{kind}/{doc['id']}"
                    data[key] = get("demo/" + key)
            for topic in ("refund", "shipping", "leave", "spanish"):
                scenario = get("scenario?topic=" + topic)
                for step in ("before", "after", "pinned"):
                    scenario[step].pop("elapsed", None)
                data["tour/" + topic] = scenario
            data["chat"] = {q: post("chat", question=q) for q, _ in chat.SAMPLES}
            texts = (
                demo.GOOD
                + demo.OLD
                + demo.WRONG
                + demo.UNKNOWN
                + [
                    "Standard shipping takes 5 business days. The free trial lasts 60 days. Gift cards never expire.",
                    "In January 2026, you can request a refund within 30 days.",
                ]
            )
            data["results"] = {text: post("preview", text=text) for text in texts}
            # For the slider, a claim without an explicit date has one result per policy interval.
            dates = sorted({"0001-01-01", *(d["effective"] for d in summary["documents"])})
            data["timeline"] = [post("preview", text=demo.OLD[0], as_of=day) for day in dates]
            checks = []
            with store.connection(app.file_for("demo")) as db:
                for row in db.execute("SELECT * FROM checks ORDER BY created DESC, id DESC"):
                    assert row["sample"] and row["text"] in data["results"]
                    checks.append([row["id"], row["created"], texts.index(row["text"])])
                events = [
                    dict(e)
                    for e in db.execute(
                        "SELECT id, at, action, detail FROM events WHERE check_id IS NULL"
                    )
                ]
                # Each seeded check has exactly one matching audit event.
                offset = len(events)
                assert not db.execute(
                    "SELECT 1 FROM events WHERE check_id IS NOT NULL AND id!=check_id+?", (offset,)
                ).fetchone()
            assert len(checks) == summary["total"]
            data["history"] = {"checks": checks, "events": events}
            output = Path(__file__).resolve().parents[1] / "showcase" / "samples.json"
            output.parent.mkdir(exist_ok=True)
            output.write_text(
                json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n", encoding="utf-8"
            )
            print(f"Exported {len(checks)} sample verifications and {len(data['chat'])} chatbot prompts")


if __name__ == "__main__":
    export()

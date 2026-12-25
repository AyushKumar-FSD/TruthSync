import csv
import os
import httpx
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from evaluation.benchmark import metrics
from server import app, demo, store
from server.engine import Knowledge


def source(body, start="2026-01-01", title="Refund Policy", authority="Official", **options):
    return dict(title=title, effective=start, authority=authority, body=body, **options)


class EvidenceTest(unittest.TestCase):
    def setUp(self):
        self.old = source("The refund period is 30 days.")
        self.new = source("The refund period is 15 days.", "2026-12-01")

    def kb(self, *docs):
        return Knowledge(
            [dict({"expires": None}, id=i, version=i, **doc) for i, doc in enumerate(docs, 1)]
        )

    def test_effective_boundary_and_natural_dates(self):
        kb = self.kb(self.old, self.new)
        text = demo.OLD[0]
        for day, expected in [
            ("2025-12-31", "unsupported"),
            ("2026-11-30", "verified"),
            ("2026-12-01", "outdated"),
        ]:
            with self.subTest(day=day):
                self.assertEqual(kb.check(text, day)["status"], expected)
        self.assertEqual(kb.check("In January 2026, " + text, "2026-12-24")["status"], "verified")
        c = kb.check(text, "2026-12-01")
        self.assertEqual([s["version"] for s in c["citations"]], [2, 1])
        self.assertEqual(c["correction"], self.new["body"])

    def test_expiration_does_not_revive_superseded_version(self):
        kb = self.kb(self.old, dict(self.new, expires="2026-12-20"))
        result = kb.check(demo.OLD[0], "2026-12-20")
        self.assertEqual(result["status"], "unsupported")
        self.assertTrue(result["citations"][0]["historical"])

    def test_agreement_required_at_equal_authority(self):
        conflict = dict(self.new, title="Help Center")
        kb = self.kb(self.old, conflict)
        self.assertEqual(len(kb.conflicts("2026-12-01")), 1)
        for text in [self.old["body"], "The refund period is 45 days."]:
            c = kb.check(text, "2026-12-02")
            self.assertEqual(c["status"], "unsupported")
            self.assertTrue(c["conflict"])
            self.assertIsNone(c["correction"])
        kb = self.kb(self.old, dict(conflict, authority="Reference"))
        self.assertEqual(kb.check(self.old["body"], "2026-12-02")["status"], "verified")

    def test_processing_is_not_a_refund_window(self):
        for text in ["Refunds take 15 days to process.", "Refunds are processed in 15 days."]:
            self.assertEqual(self.kb(self.new).check(text, "2026-12-01")["status"], "unsupported")

    def test_duplicate_references_cannot_displace_authority(self):
        docs = [source(demo.OLD[0], "2026-12-10", f"FAQ {i}", "Reference") for i in range(9)]
        result = self.kb(*docs, self.new).check(demo.OLD[0], "2026-12-24")
        self.assertEqual(result["status"], "contradiction")
        self.assertTrue(result["conflict"])
        self.assertEqual(result["citations"][0]["authority"], "Official")

    def test_dates_qualifiers_and_coverage(self):
        kb = self.kb(self.old, self.new)
        for date in ("January 15, 2026", "15 January 2026", "Jan 15th, 2026", "2026-01-15"):
            c = kb.check(f"As of {date}, {demo.OLD[0]}", "2026-12-24")
            self.assertEqual((c["day"], c["status"]), ("2026-01-15", "verified"))
        for text in (
            "The refund period is 15 business days.",
            "Refunds take 15 working days to process.",
        ):
            self.assertEqual(kb.check(text, "2026-12-24")["status"], "unsupported")
        result = kb.verify(demo.OLD[0] + " " + demo.UNKNOWN[0], "2026-12-24")
        self.assertEqual(result["coverage"], 50)
        self.assertGreater(result["confidence"], 0)

    def test_equivalent_durations(self):
        kb = self.kb(source("The free trial lasts 14 days. The product warranty lasts 12 months."))
        for text in ["The free trial lasts two weeks.", "The product warranty lasts one year."]:
            self.assertEqual(kb.check(text, "2026-12-01")["status"], "verified")

    def test_stable_undated_ties_and_ambiguous_dates(self):
        kb = self.kb(self.old, self.new)
        hits = kb.retrieve(self.old["body"], None, baseline=True)
        self.assertEqual([c["version"] for _, c in hits], [2, 1])
        c = kb.check("In January 2026 and in December 2026, the refund period is 30 days.", "2026-12-01")
        self.assertEqual(c["status"], "unsupported")

    def test_individual_claims_and_sample_verdicts(self):
        kb = self.kb(*(source(b, d, t, a) for t, d, a, b in demo.SOURCES))
        for group, expected in [
            (demo.GOOD, "verified"),
            (demo.OLD, "outdated"),
            (demo.WRONG, "contradiction"),
            (demo.UNKNOWN, "unsupported"),
        ]:
            for text in group:
                with self.subTest(text=text):
                    self.assertEqual(kb.check(text, "2026-12-24")["status"], expected)
        result = kb.verify(
            "International shipping is available but the free trial lasts 60 days. Gift cards expire.",
            "2026-12-24",
        )
        self.assertEqual(
            [c["status"] for c in result["claims"]], ["verified", "contradiction", "unsupported"]
        )
        self.assertEqual(result["coverage"], 67)
        self.assertGreater(result["confidence"], 0)

    def test_spanish_versioned_numbers(self):
        text = "El plazo de devolución es de 30 días."
        kb = self.kb(source(text), source("El plazo de devolución es de 15 días.", "2026-06-01"))
        self.assertEqual(kb.verify(text, "2026-02-01")["status"], "verified")
        self.assertEqual(kb.verify(text, "2026-06-01")["status"], "outdated")

    def test_evaluation_confusion_matrix(self):
        m = metrics(
            ["outdated", "verified", "outdated", "verified"],
            ["verified", "verified", "outdated", "outdated"],
        )
        self.assertEqual(
            m["outdated"], dict(tp=1, fp=1, fn=1, tn=1, accuracy=0.5, precision=0.5, recall=0.5, f1=0.5)
        )


class ApiTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.temp.cleanup)
        cls.enterClassContext(patch.object(app, "DATA", Path(cls.temp.name)))
        cls.enterClassContext(patch.object(app, "KEY", None))
        cls.client = cls.enterClassContext(TestClient(app.app, client=("127.0.0.1", 50000)))

    def setUp(self):
        self.enterContext(patch.object(store, "today", return_value="2026-12-24"))
        path = Path(self.temp.name) / (self._testMethodName + ".db")
        store.initialize(path, False)
        self.enterContext(
            patch.object(
                app,
                "file_for",
                side_effect=lambda space: path if space == "workspace" else app.DATA / "demo.db",
            )
        )

    def post(self, route, status=200, **payload):
        res = self.client.post("/api/workspace/" + route, json=payload)
        self.assertEqual(res.status_code, status, res.text)
        return res.json()

    def get(self, route):
        res = self.client.get("/api/workspace/" + route)
        self.assertEqual(res.status_code, 200, res.text)
        return res.json()

    def test_publish_rechecks_only_affected_answers_and_retains_history(self):
        self.post("documents", **source(demo.OLD[0]))
        live = self.post("verify", text=demo.OLD[0])
        self.post("verify", text=demo.OLD[0], as_of="2026-01-12")
        self.post("verify", text=demo.UNKNOWN[0])
        doc = self.post("documents", **source(demo.GOOD[0], "2026-12-01"))
        self.assertEqual(doc["changed"], 1)
        comparison = self.get("impact/2")
        self.assertEqual(comparison["report"]["affected"], 1)
        self.assertIn(["replace", "30", "15"], comparison["diff"])
        self.assertEqual(self.get(f"checks?run={doc['run']}")["total"], 1)
        self.assertEqual(self.get("checks/1")["status"], "outdated")
        self.assertEqual(self.get("checks/2")["status"], "verified")
        self.assertEqual(self.get("checks/3")["revision"], 1)
        self.assertEqual(self.get("summary")["flagged"], 1)
        self.post("checks/1/review", 409, revision=live["revision"])
        self.post("checks/1/review", 422, revision=2, correction=demo.UNKNOWN[0])
        fixed = self.post("checks/1/review", revision=2, correction=demo.GOOD[0])
        self.assertTrue(fixed["reviewed"])
        self.assertEqual(fixed["status"], "verified")
        self.assertEqual(self.get("summary")["corrected"], 1)
        snapshots = [e["snapshot"]["status"] for e in self.get("events?check_id=1")["rows"]]
        self.assertEqual(snapshots, ["verified", "outdated", "verified"])

    def test_scheduled_version_then_expiration(self):
        self.post("documents", **source(demo.OLD[0]))
        self.post("verify", text=demo.OLD[0])
        self.post("documents", **source(demo.GOOD[0], "2027-02-01", expires="2027-02-03"))
        self.assertEqual(self.get("checks/1")["status"], "verified")
        with patch.object(store, "today", return_value="2027-02-01"):
            self.assertEqual(self.get("checks/1")["status"], "outdated")
        with patch.object(store, "today", return_value="2027-02-03"):
            self.assertEqual(self.get("checks/1")["status"], "unsupported")

    def test_review_keeps_claim_date(self):
        self.post("documents", **source(demo.OLD[0]))
        self.post("documents", **source(demo.GOOD[0], "2026-12-01"))
        original = self.post(
            "verify", text="In January 2026, you could request a refund within 15 days."
        )
        fix = original["claims"][0]["correction"]
        self.post("checks/1/review", 422, revision=1, correction=demo.GOOD[0])
        approved = self.post("checks/1/review", revision=1, correction=fix)
        self.assertEqual(approved["claims"][0]["day"], "2026-01-01")

    def test_review_reopens_on_new_support_and_changes(self):
        self.post("verify", text=demo.GOOD[0])
        self.post("checks/1/review", revision=1)
        self.assertEqual(self.get("summary")["pending"], 0)
        self.post("documents", **source(demo.OLD[0]))
        self.assertEqual(self.get("summary")["pending"], 1)
        self.post("documents", 422, **source("Other text."))
        self.assertEqual(len(self.get("summary")["documents"]), 1)

    def test_batch_is_atomic_and_exports_safe_csv(self):
        self.post("batch", 422, responses=["First answer.", "x. " * 50])
        self.assertEqual(self.get("checks")["total"], 0)
        self.post("batch", responses=["=SUM(1,2)", "Test another response."])
        report = self.client.get("/api/workspace/checks?export=true&q=SUM")
        rows = list(csv.reader(io.StringIO(report.content.decode("utf-8-sig"))))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[1][1], "'=SUM(1,2)")
        self.assertEqual(rows[1][6], "unsupported")

    def test_local_access_and_key(self):
        self.assertEqual(
            self.client.get(
                "/api/workspace/summary", headers={"origin": "https://other.test"}
            ).status_code,
            403,
        )
        with patch.object(app, "KEY", "test-secret"):
            self.assertEqual(self.client.get("/api/demo/summary").status_code, 401)
            self.assertEqual(
                self.client.get(
                    "/api/demo/summary", headers={"Authorization": "Bearer test-secret"}
                ).status_code,
                200,
            )
        self.assertGreater(self.client.get("/api/demo/summary").json()["total"], 0)
        self.assertEqual(self.get("summary")["total"], 0)

    def test_external_verifier_cannot_publish_or_read_history(self):
        with patch.object(app, "KEY", "admin"), patch.object(app, "VERIFY_KEY", "verifier"):
            headers = {"Authorization": "Bearer verifier"}
            self.assertEqual(
                self.client.post(
                    "/api/workspace/verify", headers=headers, json={"text": "An external claim."}
                ).status_code,
                200,
            )
            self.assertEqual(self.client.get("/api/workspace/events", headers=headers).status_code, 401)
            self.assertEqual(
                self.client.post(
                    "/api/workspace/documents", headers=headers, json=source(demo.OLD[0])
                ).status_code,
                401,
            )

    def test_pdf_and_bad_input(self):
        pdf = PdfWriter()
        page = pdf.add_blank_page(300, 300)
        font = DictionaryObject(
            {
                NameObject("/Type"): NameObject("/Font"),
                NameObject("/Subtype"): NameObject("/Type1"),
                NameObject("/BaseFont"): NameObject("/Helvetica"),
            }
        )
        page[NameObject("/Resources")] = DictionaryObject(
            {NameObject("/Font"): DictionaryObject({NameObject("/F1"): font})}
        )
        content = DecodedStreamObject()
        content.set_data(b"BT /F1 12 Tf 10 100 Td (Refund period is 30 days.) Tj ET")
        page[NameObject("/Contents")] = content
        out = io.BytesIO()
        pdf.write(out)
        headers = {"Content-Type": "application/pdf"}
        response = self.client.post("/api/extract", content=out.getvalue(), headers=headers)
        self.assertEqual(response.json()["body"], "Refund period is 30 days.")
        self.assertEqual(
            self.client.post("/api/extract", content=b"invalid", headers=headers).status_code, 422
        )
        self.post("verify", 422, text=" ")
        self.post("verify", 422, text="In 2026-02-31, refunds were allowed.")
        self.post("documents", 422, **source("text", expires="2025-12-01"))

    def test_scenario_is_isolated(self):
        res = self.client.post("/api/sandbox/preview", json={"text": demo.OLD[0], "as_of": "2026-12-24"})
        self.assertEqual(res.json()["status"], "outdated")
        for topic in ("shipping", "leave", "spanish"):
            sample = self.client.get("/api/scenario?topic=" + topic).json()
            self.assertEqual(sample["after"]["status"], "outdated")
            self.assertEqual(sample["corrected"]["status"], "verified")
        r = self.client.get("/api/scenario").json()
        self.assertEqual(
            [r[k]["status"] for k in ("before", "after", "pinned", "corrected")],
            ["verified", "outdated", "verified", "verified"],
        )
        self.assertEqual(self.get("summary")["total"], 0)

    def test_playground(self):
        with patch.object(app, "file_for", return_value=app.DATA / "demo.db"):
            data = self.client.post(
                "/api/demo/chat", json={"question": "What is the refund window?"}
            ).json()
            self.assertEqual(data["result"]["status"], "outdated")

    def test_named_roles_and_audit(self):
        people = {role: dict(role=role, token=role * 8) for role in ("admin", "reviewer", "developer")}
        with patch.object(app, "USERS", people):

            def headers(name):
                return {"Authorization": "Bearer " + people[name]["token"]}

            def submit(name, endpoint, body):
                return self.client.post("/api/workspace/" + endpoint, headers=headers(name), json=body)

            for role in ("developer", "reviewer"):
                self.assertEqual(submit(role, "documents", source(demo.GOOD[0])).status_code, 403)
            submit("admin", "documents", source(demo.GOOD[0])).raise_for_status()
            submit("developer", "verify", dict(text=demo.OLD[0])).raise_for_status()
            self.assertEqual(submit("developer", "checks/1/review", dict(revision=1)).status_code, 403)
            submit(
                "reviewer", "checks/1/review", dict(revision=1, correction=demo.GOOD[0])
            ).raise_for_status()
            self.assertEqual(
                self.client.get("/api/workspace/events", headers=headers("admin")).json()["rows"][0][
                    "actor"
                ],
                "reviewer",
            )

    def test_background_recheck_and_webhook(self):
        self.post("documents", **source(demo.OLD[0]))
        self.post("verify", text=demo.OLD[0])
        path = app.file_for("workspace")
        with (
            patch.object(store, "SYNC_LIMIT", 0),
            patch.dict(os.environ, TRUTHSYNC_WEBHOOK="https://example.org/mock"),
        ):
            r = self.post("documents", **source(demo.GOOD[0], "2026-12-01"))
            self.assertTrue(r["queued"])
            store.process_pending(path)
            store.process_pending(path)
            self.assertEqual(self.get("summary")["latest"]["outdated"], 1)
            with patch(
                "httpx.post",
                side_effect=[
                    httpx.TimeoutException("timeout"),
                    httpx.Response(200, request=httpx.Request("POST", "https://example.org")),
                ],
            ) as send:
                with self.assertRaises(httpx.TimeoutException):
                    app.access.notify(path, "https://example.org/mock")
                app.access.notify(path, "https://example.org/mock")
                app.access.notify(path, "https://example.org/mock")
                self.assertEqual(send.call_count, 2)
                payload = send.call_args.kwargs["json"]
                self.assertEqual(payload["changed"], 1)
                self.assertNotIn("text", payload)

    def test_public_demo_is_read_only(self):
        with patch.object(app, "PUBLIC", True):
            self.assertEqual(self.client.get("/api/workspace/summary").status_code, 403)
            self.assertEqual(
                self.client.post("/api/demo/verify", json={"text": "Private"}).status_code, 403
            )
            self.assertEqual(
                self.client.post(
                    "/api/demo/chat", json={"question": "Test", "external": True}
                ).status_code,
                403,
            )
            self.assertEqual(
                self.client.post("/api/demo/preview", json={"text": demo.OLD[0]}).status_code, 200
            )

    def test_static_frontend_only_has_public_preview_access(self):
        origin = "https://demo.example.org"
        with patch.object(app, "PUBLIC", True), patch.object(app, "DEMO_ORIGIN", origin):
            for host, route, expected in [
                (origin, "demo/preview", 200),
                (origin, "workspace/preview", 403),
                (origin, "demo/verify", 403),
                (origin + ".invalid", "demo/preview", 403),
            ]:
                r = self.client.post(
                    "/api/" + route, headers={"origin": host}, json={"text": demo.OLD[0]}
                )
                self.assertEqual(r.status_code, expected)

    def test_scanned_pdf(self):
        from PIL import Image, ImageDraw, ImageFont

        img = Image.new("RGB", (1000, 170), "white")
        ImageDraw.Draw(img).text(
            (60, 46), "Refund period is 30 days.", font=ImageFont.load_default(size=54), fill="black"
        )
        out = io.BytesIO()
        img.save(out, format="PDF", resolution=144)
        res = self.client.post(
            "/api/extract", content=out.getvalue(), headers={"Content-Type": "application/pdf"}
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(res.json()["ocr_pages"], 1)
        self.assertIn("30", res.json()["body"])

    def test_external_models(self):
        with (
            patch.dict(
                os.environ, TRUTHSYNC_CHAT_URL="https://example.org/chat", TRUTHSYNC_CHAT_MODEL="test"
            ),
            patch(
                "httpx.post",
                return_value=httpx.Response(
                    200,
                    json={"choices": [{"message": {"content": "A reply."}}]},
                    request=httpx.Request("POST", "https://example.org/chat"),
                ),
            ) as send,
        ):
            self.assertEqual(app.chat.answer("Question?", True), "A reply.")
            self.assertEqual(
                send.call_args.kwargs["json"]["messages"], [{"role": "user", "content": "Question?"}]
            )

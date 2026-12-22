import base64
import http.cookiejar
import json
import os
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener
from unittest.mock import patch

from app import GameServer


class GameApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.workspace = tempfile.TemporaryDirectory()
        cls.addClassCleanup(cls.workspace.cleanup)
        database = Path(cls.workspace.name) / "game.sqlite3"
        with patch.dict(os.environ, {"AUTHOR_ADMIN_PASSWORD": "api-test-only"}, clear=True):
            cls.server = GameServer(("127.0.0.1", 0), database)
        cls.addClassCleanup(cls.server.server_close)
        cls.worker = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.worker.start()
        cls.addClassCleanup(cls.worker.join, 3)
        cls.addClassCleanup(cls.server.shutdown)
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"

    def setUp(self):
        self.cookies = http.cookiejar.CookieJar()
        self.browser = build_opener(HTTPCookieProcessor(self.cookies))

    def call(self, path, data=None, status=200, *, headers=None, json_response=True):
        encoded = None if data is None else json.dumps(data).encode()
        request = Request(self.url + path, data=encoded, headers=headers or {})
        if encoded is not None:
            request.add_header("Content-Type", "application/json")
        try:
            response = self.browser.open(request, timeout=5)
        except HTTPError as error:
            response = error
        with response:
            self.assertEqual(response.status, status)
            body = response.read()
        return json.loads(body) if json_response else body.decode()

    def test_story_checkpoint_evidence_is_optional_and_report_is_sealed(self):
        self.call("/api/state", status=404)
        state = self.call("/api/start", {"mode": "immersive"})
        self.assertEqual(state["total"], 12)
        self.assertNotIn("actual", state["current"])
        self.assertNotIn("source", state["current"])
        self.assertRegex(state["current"]["id"], "^[A-F0-9]{8}$")
        self.call("/api/report", status=409)
        self.call("/api/shift", {"action": "finish"}, status=409)
        self.call("/api/shift", {"action": "continue"}, status=409)

        document_id = state["current"]["id"]
        draft = self.call("/api/progress", {"id": document_id, "evidence": [], "decision": "AI"})["draft"]
        self.assertEqual(draft["decision"], "AI")
        self.assertEqual(self.call("/api/state")["draft"], draft)
        self.call("/api/progress", {"id": document_id, "evidence": [True]}, status=400)
        self.call("/api/progress", {"id": document_id, "evidenceKinds": ["made-up"]}, status=400)

        for order in range(1, 11):
            payload = {"id": state["current"]["id"], "decision": "AI" if order == 1 else "Unsure"}
            state = self.call("/api/response", payload)
            self.assertEqual(state["reviewed"], order)
            self.assertNotIn("actual", state["archived"][-1])
        self.assertEqual(state["phase"], "decision")
        self.assertIsNone(state["current"])
        self.assertIn("ten_down", state["achievements"])
        self.assertNotIn("marked_evidence", state["achievements"])
        self.call("/api/report", status=409)

        state = self.call("/api/shift", {"action": "read_letter"})
        self.assertTrue(state["letterOpened"])
        self.assertIn("a_note_left_behind", state["achievements"])
        state = self.call("/api/shift", {"action": "continue"})
        self.assertEqual(state["phase"], "overtime")
        self.assertEqual(state["current"]["order"], 11)
        self.assertNotIn("stayed_a_little_longer", state["achievements"])
        self.assertEqual(state, self.call("/api/state"))
        self.call("/api/shift", {"action": "finish"})
        report = self.call("/api/report")
        self.assertEqual((report["reviewed"], report["judged"], report["unsure"]), (10, 1, 9))
        humans = [entry for entry in report["archive"] if entry["actual"] == "Human"]
        self.assertTrue(humans)
        self.assertTrue(all(entry["source"]["url"].startswith("https://") for entry in humans))
        self.assertTrue(all(entry["correct"] is None for entry in report["archive"] if entry["decision"] == "Unsure"))

    def test_research_demo_is_tagged_and_story_events_stay_out(self):
        state = self.call("/api/start", {"mode": "research", "consent": True})
        self.assertEqual(state["dataset"], "demo")
        self.call("/api/shift", {"action": "read_letter"}, status=409)
        for index in range(12):
            payload = {"id": state["current"]["id"], "decision": "Human"}
            if index == 0:
                payload["evidenceKinds"] = ["whole_passage", "tone", "tone"]
            state = self.call("/api/response", payload)
            self.assertEqual(state, self.call("/api/response", payload))
        self.assertEqual(state["phase"], "finished")
        report = self.call("/api/report")
        self.assertEqual(report["archive"][0]["evidenceKinds"], ["tone", "whole"])
        self.assertEqual(report["achievements"], [])
        self.call("/api/withdraw", {"confirm": False}, status=400)
        self.call("/api/withdraw", {"confirm": True})
        self.call("/api/state", status=404)
        self.call("/api/start", {"mode": "immersive"})
        self.call("/api/reset", {})
        self.call("/api/state", status=404)

    def test_admin_requires_credentials_and_defaults_to_formal_dataset(self):
        self.call("/admin", status=401)
        header = {"Authorization": "Basic " + base64.b64encode(b"admin:api-test-only").decode()}
        data = self.call("/admin/export", headers=header)
        self.assertEqual(data, {"dataset": "research", "rows": []})
        csv_data = self.call("/admin/export?format=csv&dataset=demo", headers=header, json_response=False)
        self.assertIn("documentId", csv_data)


if __name__ == "__main__":
    unittest.main()

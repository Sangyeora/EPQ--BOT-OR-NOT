"""Run with python -m unittest discover -s tests. No data leaves the temporary DB."""

import base64
import csv
import io
import json
import os
import tempfile
import threading
import unittest
from http.cookiejar import CookieJar
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import HTTPCookieProcessor, Request, build_opener

from app import GameServer


class ResearchTests(unittest.TestCase):
    def setUp(self):
        workspace = tempfile.TemporaryDirectory()
        self.addCleanup(workspace.cleanup)
        with patch.dict(os.environ, {"AUTHOR_ADMIN_PASSWORD": "test"}, clear=True):
            self.server = GameServer(("127.0.0.1", 0), Path(workspace.name) / "test.sqlite3")
        worker = threading.Thread(target=self.server.serve_forever, args=(.025,), daemon=True)
        worker.start()
        self.addCleanup(self.server.server_close)
        self.addCleanup(worker.join, 3)
        self.addCleanup(self.server.shutdown)
        self.browser = build_opener(HTTPCookieProcessor(CookieJar()))
        self.auth = {"Authorization": "Basic " + base64.b64encode(b"admin:test").decode()}
        self.docs = [
            {"id": "H", "pair": "p", "label": "Human", "text": "I, I can’t tell.",
             "permissions": "fixture", "provenance": "fixture"},
            {"id": "A", "pair": "p", "label": "AI", "text": "I, I can't tell.",
             "generation": "fixture"},
        ]

    def call(self, path, body=None, status=200, *, headers=None):
        if headers is None:
            headers = {"X-Author-Mode": "research"}
        request = Request(f"http://127.0.0.1:{self.server.server_port}" + path, headers=headers)
        if body is not None:
            request.add_header("Content-Type", "application/json")
            request.data = json.dumps(body).encode()
        try:
            response = self.browser.open(request, timeout=5)
        except HTTPError as error:
            response = error
        with response:
            raw = response.read().decode()
            self.assertEqual(response.status, status, raw[:300])
            return json.loads(raw) if response.headers.get_content_type() == "application/json" else raw

    def admin(self, path, body=None, status=200):
        return self.call("/admin/" + path, body, status, headers={**self.auth, "X-Author-Admin": "1"})

    def publish(self, dataset="pilot", status=200, human_revision=1):
        self.admin("release", {"dataset": dataset, "length": 2, "information": "Fixture only",
                               "revisions": {"H": human_revision, "A": 1}}, status)
        return self.call("/api/study")

    def test_admin_and_immutable_releases(self):
        for url in ("/admin", "/admin/library", "/admin/results", "/admin/export", "/admin/corpus"):
            self.call(url, status=401)
        self.call("/admin/documents", {"documents": self.docs}, 403, headers=self.auth)
        self.admin("import", {"format": "json", "content": json.dumps(self.docs)})
        self.admin("import", {"format": "csv", "content": "id,pair,label,text\nB,q,AI,First\nA,q,Human,Second"}, 400)
        self.assertEqual(len(self.admin("library")["documents"]), 2)  # atomic import
        self.publish("research", 400)  # approval switch defaults off
        original = self.publish()
        self.assertNotIn("documents", original)
        self.admin("documents", {"documents": [{**self.docs[0], "revision": 1, "text": "Edited."}]})
        self.assertEqual(len(self.admin("library?id=H")["history"]), 2)
        self.publish(status=400)  # stale revision
        self.assertNotIn("Edited.", self.admin("corpus?version=" + original["version"] + "&format=csv"))
        self.server.approved = True
        current = self.publish("research", human_revision=2)
        self.assertNotEqual(original["version"], current["version"])
        self.call("/api/start", {"mode": "research", "consent": True, "version": original["version"]}, 409)
        self.assertIn("Edited.", self.admin("corpus?version=" + current["version"] + "&format=csv"))

    def test_consent_progress_statistics_and_withdrawal(self):
        self.admin("documents", {"documents": self.docs})
        self.server.approved = True
        version = self.publish("research")["version"]
        request = {"mode": "research", "version": version}
        self.call("/api/start", request, 403)
        state = self.call("/api/start", {**request, "consent": True})
        self.assertEqual(state["dataset"], "research")
        for index in (0, 1):
            self.call("/api/report", status=409)
            self.assertFalse({"actor", "source", "label", "documentId"} & state["current"].keys())
            payload = {"id": state["current"]["id"], "decision": "AI"}
            self.call("/api/response", payload, 400)
            self.call("/api/response", {**payload, "decision": "Unsure", "noSpecificCue": True}, 400)
            self.call("/api/response", {**payload, "noSpecificCue": True, "evidence": [0]}, 400)
            payload.update(responseTimeMs=321 + index, evidence=[] if index else [2, 1], noSpecificCue=bool(index))
            self.call("/api/progress", payload)
            self.assertEqual(self.call("/api/state")["draft"]["responseTimeMs"], 321 + index)
            state = self.call("/api/response", payload)
            self.assertEqual(state, self.call("/api/response", payload))
            self.call("/api/response", {**payload, "decision": "Human"}, 409)
            self.assertNotIn("actual", state["archived"][-1])
            if not index:
                self.assertFalse(self.admin("export")["rows"])  # incomplete
        self.assertEqual(self.call("/api/report")["correct"], 1)
        stats = self.admin("results")
        self.assertEqual((stats["accuracy"], stats["falsePositive"], stats["falseNegative"]), (.5, 1, 0))
        first, second = stats["rows"]
        self.assertEqual(first["evidence"], [1, 2])
        self.assertEqual(first["phrases"], [{"start": 1, "end": 2, "text": first["text"][3:10]}])
        self.assertEqual(first["selectedWords"], ["I", first["text"][5:10]])
        self.assertEqual(first["timingMethod"], "client_active")
        self.assertTrue(second["noSpecificCue"])
        self.assertIn({"word": "i", "label": first["label"], "exposures": 2, "selections": 1, "rate": .5},
                      stats["rates"])
        rows = list(csv.DictReader(io.StringIO(self.admin("export?format=csv"))))
        self.assertEqual([int(row["order"]) for row in rows], [1, 2])
        for other in ("pilot", "demo", "immersive"):
            self.assertFalse(self.admin("export?dataset=" + other)["rows"])
        self.call("/api/withdraw", {"confirm": True})
        self.call("/api/state", status=404)
        self.assertFalse(self.admin("export")["rows"])
        self.assertFalse(self.admin("results")["participants"])

    def test_independent_study_cookie_and_balanced_gameplay(self):
        pilot = self.call("/api/start", {"mode": "research"})
        def play(path, body=None):
            return self.call("/api/" + path, body, headers={})
        state = play("start", {"mode": "immersive"})
        actors = []
        for index in range(12):
            if index == 10:
                state = play("shift", {"action": "continue"})
            actor = state["current"]["actor"]
            self.assertEqual(actor, play("state")["current"]["actor"])
            actors.append(actor)
            state = play("response", {"id": state["current"]["id"], "decision": "Human"})
        self.assertEqual(set(actors[:6]), set(range(1, 7)))
        self.assertEqual(set(actors[6:]), set(range(1, 7)))
        self.assertNotEqual(actors[5], actors[6])
        play("shift", {"action": "finish"})
        self.assertEqual(self.call("/api/state"), pilot)
        for block, count in (("core", 5), ("optional", 1)):
            stats = self.admin("results?dataset=immersive&block=" + block)
            self.assertEqual((stats["judged"], stats["falseNegative"]), (count * 2, count))
            self.assertTrue(all(row["block"] == block for row in stats["rows"]))
            self.assertTrue(all("actor" not in row for row in stats["rows"]))

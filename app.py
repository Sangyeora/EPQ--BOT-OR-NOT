"""Serve the game and keep its anonymous review sessions on disk."""

from __future__ import annotations

import argparse
import base64
import binascii
import csv
import hashlib
import json
import mimetypes
import os
import re
import secrets
import sqlite3
from contextlib import closing, contextmanager
from datetime import datetime, timezone
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

import study
from corpus import WORD_PATTERN, assign_actors, assign_documents, load_corpus
from study import now

ROOT = Path(__file__).resolve().parent
COOKIE = "author_unknown_session"
STUDY_COOKIE = "author_unknown_study"
TOKEN_PATTERN = re.compile(r"[A-Za-z0-9_-]{43}")
EVIDENCE_KINDS = ("tone", "impression", "syntax", "whole")
EVIDENCE_ALIASES = {"sentence_structure": "syntax", "whole_passage": "whole"}
DECISIONS = {"ai": "AI", "human": "Human", "unsure": "Unsure"}
EVENT_ACHIEVEMENTS = {
    "mark_evidence": "marked_evidence",
    "remove_evidence": "second_thoughts",
    "look_up": "curious_examiner",
}
SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    documents TEXT NOT NULL,
    progress TEXT NOT NULL,
    created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bugs (
    id INTEGER PRIMARY KEY,
    description TEXT NOT NULL,
    created_at TEXT NOT NULL
);
"""


class ApiError(Exception):
    def __init__(self, status, code, message):
        super().__init__(message)
        self.status = status
        self.code = code


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()


def segments(text):
    parts = []
    end = 0
    for index, match in enumerate(WORD_PATTERN.finditer(text)):
        if end < match.start():
            parts.append({"text": text[end:match.start()]})
        parts.append({"text": match.group(), "index": index})
        end = match.end()
    if end < len(text):
        parts.append({"text": text[end:]})
    return parts


def document_view(document):
    return {"id": document["id"], "order": document["order"], "segments": segments(document["text"])}


def read_evidence(body, document):
    evidence = body.get("evidence", [])
    kinds = body.get("evidenceKinds", [])
    no_cue = body.get("noSpecificCue", False)
    word_count = sum(1 for _ in WORD_PATTERN.finditer(document["text"]))
    if not isinstance(evidence, list) or len(evidence) > word_count or any(
        type(index) is not int or not 0 <= index < word_count for index in evidence
    ):
        raise ApiError(400, "invalid_evidence", "Choose words from the active document.")
    if not isinstance(kinds, list) or any(not isinstance(kind, str) for kind in kinds):
        raise ApiError(400, "invalid_evidence", "Choose a supported evidence category.")
    categories = {EVIDENCE_ALIASES.get(kind, kind) for kind in kinds}
    if categories.difference(EVIDENCE_KINDS):
        raise ApiError(400, "invalid_evidence", "Choose a supported evidence category.")
    if type(no_cue) is not bool or (no_cue and (evidence or categories)):
        raise ApiError(400, "invalid_evidence", "Choose evidence or no specific cue.")
    return {
        "evidence": sorted(set(evidence)),
        "evidenceKinds": [kind for kind in EVIDENCE_KINDS if kind in categories],
        "noSpecificCue": no_cue,
    }


def active_time(body):
    milliseconds = body.get("responseTimeMs")
    if milliseconds is not None and (type(milliseconds) is not int or not 0 <= milliseconds < 2 ** 53):
        raise ApiError(400, "invalid_time", "Supply a non-negative response time in milliseconds.")
    return milliseconds


class Session:
    def __init__(self, documents, progress):
        self.documents = documents
        self.progress = progress
        if progress["mode"] == "immersive" and "actors" not in progress:
            # Legacy saves did not include a cast. A random public ID is stable across reloads.
            progress["actors"] = [int(doc["id"], 16) % 6 + 1 for doc in documents]

    @property
    def decisions(self):
        return self.progress["decisions"]

    @property
    def minimum(self):
        return min(10, len(self.documents)) if self.progress["mode"] == "immersive" else len(self.documents)

    @property
    def phase(self):
        if self.progress["finished"]:
            return "finished"
        if len(self.decisions) < self.minimum:
            return "review"
        if len(self.decisions) < len(self.documents) and self.progress["continued"]:
            return "overtime"
        return "decision"

    def unlock(self, name):
        if self.progress["mode"] == "immersive" and name not in self.progress["achievements"]:
            self.progress["achievements"].append(name)

    def view(self, report=False):
        archive = []
        for document, verdict in zip(self.documents, self.decisions):
            entry = {**document_view(document), **verdict}
            if report:
                label = document["label"]
                entry["actual"] = label
                entry["correct"] = None if verdict["decision"] == "Unsure" else verdict["decision"] == label
                if document.get("citation"):
                    entry["source"] = document["citation"]
            archive.append(entry)
        total = len(self.documents)
        reviewed = len(self.decisions)
        current = None
        if self.phase in {"review", "overtime"} and reviewed < total:
            current = document_view(self.documents[reviewed])
            if self.progress["mode"] == "immersive":
                current["actor"] = self.progress["actors"][reviewed]
        view = {
            "mode": self.progress["mode"], "dataset": self.progress["dataset"], "phase": self.phase,
            "version": self.progress.get("version", "legacy"),
            "current": current, "archived": archive, "total": total, "reviewed": reviewed,
            "minimum": self.minimum, "remaining": total - reviewed,
            "achievements": self.progress["achievements"], "letterOpened": self.progress["letterOpened"],
            "draft": self.progress.get("draft") if current else None,
        }
        if self.progress["mode"] == "research":
            view["information"] = self.progress.get("information", "")
        if report:
            unsure = sum(entry["decision"] == "Unsure" for entry in archive)
            view.update(
                archive=archive, unsure=unsure, judged=reviewed - unsure,
                correct=sum(entry["correct"] is True for entry in archive),
                evidenceTotal=sum(len(entry["evidence"]) + len(entry["evidenceKinds"]) for entry in archive),
            )
        return view

    def current_for(self, public_id):
        if self.phase not in {"review", "overtime"}:
            raise ApiError(409, "shift_not_reviewing", "Resume the shift before filing another document.")
        document = self.documents[len(self.decisions)]
        if document["id"] != public_id:
            raise ApiError(409, "document_changed", "That document is no longer active.")
        return document

    def save_draft(self, body):
        document = self.current_for(body.get("id"))
        draft = {"id": document["id"], **read_evidence(body, document)}
        elapsed = active_time(body)
        if elapsed is not None:
            draft["responseTimeMs"] = elapsed
        decision = body.get("decision")
        if decision is not None:
            if not isinstance(decision, str) or decision.casefold() not in DECISIONS:
                raise ApiError(400, "invalid_decision", "Choose AI, Human, or Unsure.")
            draft["decision"] = DECISIONS[decision.casefold()]
        self.progress["draft"] = draft
        if draft["evidence"] or draft["evidenceKinds"]:
            self.unlock("marked_evidence")

    def submit(self, body):
        decision = body.get("decision")
        if not isinstance(decision, str) or decision.casefold() not in DECISIONS:
            raise ApiError(400, "invalid_decision", "Choose AI, Human, or Unsure.")
        choice = DECISIONS[decision.casefold()]
        public_id = body.get("id")
        # A retry of an accepted verdict is idempotent, including after shift closure.
        for document, verdict in zip(self.documents, self.decisions):
            if document["id"] == public_id:
                if all(verdict[key] == value for key, value in read_evidence(body, document).items()) and verdict["decision"] == choice:
                    return
                raise ApiError(409, "already_filed", "That decision has already been saved.")
        document = self.current_for(public_id)
        verdict = read_evidence(body, document)
        if self.progress["mode"] == "research" and self.progress["dataset"] in ("pilot", "research"):
            if choice == "Unsure":
                raise ApiError(400, "binary_required", "Choose AI or Human.")
            if not (verdict["evidence"] or verdict["noSpecificCue"]):
                raise ApiError(400, "evidence_required", "Mark evidence or confirm that no specific cue influenced you.")
        measured = active_time(body)
        recorded = now()
        elapsed = (datetime.fromisoformat(recorded) - datetime.fromisoformat(self.progress["readStarted"])).total_seconds()
        self.decisions.append({
            "decision": choice, **verdict, "submittedAt": recorded,
            "responseTimeMs": max(0, round(elapsed * 1000)) if measured is None else measured,
            "timingMethod": "server_elapsed" if measured is None else "client_active",
        })
        self.progress.update(draft=None, readStarted=recorded)
        self.unlock("first_file")
        if len(self.decisions) == 10:
            self.unlock("ten_down")
        if verdict["evidence"] or verdict["evidenceKinds"]:
            self.unlock("marked_evidence")
        if self.progress["mode"] == "research" and len(self.decisions) == len(self.documents):
            self.progress["finished"] = True

    def act(self, action):
        if action == "finish":
            if len(self.decisions) < self.minimum:
                raise ApiError(409, "minimum_unmet", "Review the required documents before finishing.")
            self.progress.update(finished=True, draft=None)
            self.unlock("shift_complete")
        elif self.progress["mode"] != "immersive":
            raise ApiError(409, "action_unavailable", "That action is available in the story mode.")
        elif action == "continue":
            if self.phase == "overtime":
                return
            if self.phase != "decision" or len(self.decisions) == len(self.documents):
                raise ApiError(409, "shift_not_ready", "There are no additional files ready for this shift.")
            self.progress.update(continued=True, readStarted=now())
        elif action == "open_drawer" and len(self.decisions) >= 10:
            self.unlock("secret_drawer")
        elif action == "read_note" and "secret_drawer" in self.progress["achievements"]:
            self.progress["letterOpened"] = True
            self.unlock("a_note_left_behind")
        elif action == "read_letter":
            self.progress["letterOpened"] = True
            self.unlock("between_pages")
            self.unlock("a_note_left_behind")
        elif isinstance(action, str) and action in EVENT_ACHIEVEMENTS:
            self.unlock(EVENT_ACHIEVEMENTS[action])
        else:
            raise ApiError(400, "invalid_action", "Choose a supported shift action.")


class Store:
    def __init__(self, database):
        self.database = Path(database)
        self.database.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with closing(sqlite3.connect(self.database)) as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript(SCHEMA + study.SCHEMA)
        self.database.chmod(0o600)

    @contextmanager
    def connection(self, write=False):
        with closing(sqlite3.connect(self.database, timeout=5)) as connection:
            if write:
                connection.execute("BEGIN IMMEDIATE")
            with connection:
                yield connection

    @staticmethod
    def key(token):
        return hashlib.sha256(token.encode("ascii")).hexdigest()

    def create(self, documents, mode, dataset, version, information=""):
        token = secrets.token_urlsafe(32)
        snapshot = [
            {**document, "id": secrets.token_hex(4).upper(), "documentId": document["id"], "order": order}
            for order, document in enumerate(documents, 1)
        ]
        progress = {
            "mode": mode, "dataset": dataset, "version": version, "decisions": [], "finished": False, "continued": False,
            "achievements": [], "letterOpened": False, "draft": None, "readStarted": now(),
        }
        if mode == "immersive":
            progress["actors"] = assign_actors(len(snapshot))
        elif dataset in ("pilot", "research"):
            progress["consentedAt"] = now()
            progress["information"] = information
        with self.connection(write=True) as connection:
            connection.execute(
                "INSERT INTO sessions VALUES (?, ?, ?, ?)",
                (self.key(token), json.dumps(snapshot), json.dumps(progress), now()),
            )
        return token, Session(snapshot, progress)

    @contextmanager
    def session(self, token, write=False):
        if not token or not TOKEN_PATTERN.fullmatch(token):
            raise ApiError(404, "no_session", "There is no saved investigation in this browser.")
        key = self.key(token)
        with self.connection(write) as connection:
            row = connection.execute("SELECT documents, progress FROM sessions WHERE id = ?", (key,)).fetchone()
            if row is None:
                raise ApiError(404, "no_session", "There is no saved investigation in this browser.")
            session = Session(*(json.loads(item) for item in row))
            if session.progress.get("withdrawn"):
                raise ApiError(404, "no_session", "There is no saved investigation in this browser.")
            yield session
            if write:
                connection.execute("UPDATE sessions SET progress = ? WHERE id = ?", (json.dumps(session.progress), key))


class GameServer(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, address, database):
        self.store = Store(database)
        self.demo = load_corpus()
        self.research = None
        research_path = os.environ.get("AUTHOR_RESEARCH_CORPUS")
        self.approved = os.environ.get("AUTHOR_RESEARCH_APPROVED") == "1"
        self.information = os.environ.get("AUTHOR_RESEARCH_INFORMATION", "").strip()
        if research_path and self.approved and self.information:
            self.research = load_corpus(research_path, pairs=5)
        self.admin_password = os.environ.get("AUTHOR_ADMIN_PASSWORD")
        super().__init__(address, GameHandler)


class GameHandler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        # Keep participant IPs and request paths out of game logs.
        pass

    def do_GET(self):
        self.dispatch()

    def do_HEAD(self):
        self.dispatch()

    def do_POST(self):
        self.dispatch()

    def emit(self, status, body, content_type, headers=()):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        for name, value in headers:
            self.send_header(name, value)
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(body)

    def json(self, value, status=200, headers=()):
        self.emit(status, json_bytes(value), "application/json; charset=utf-8", headers)

    def dispatch(self):
        try:
            requested = urlsplit(self.path)
            path = unquote(requested.path)
            if path.startswith("/api/"):
                self.api(path)
            elif path == "/admin" or path.startswith("/admin/"):
                self.admin(path, parse_qs(requested.query))
            else:
                self.static_file(path)
        except ApiError as error:
            self.json({"error": str(error), "code": error.code}, error.status)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except sqlite3.OperationalError:
            self.json({"error": "The storage service is busy. Try again.", "code": "storage_unavailable"}, 503)

    def static_file(self, path):
        if self.command not in {"GET", "HEAD"}:
            raise ApiError(405, "method_not_allowed", "Use GET for this page.")
        if path in {"/", "/index.html"}:
            target = ROOT / "index.html"
        elif path.startswith("/static/"):
            target = (ROOT / path.lstrip("/")).resolve()
            if not target.is_relative_to(ROOT / "static"):
                raise ApiError(404, "not_found", "That file was not found.")
        else:
            raise ApiError(404, "not_found", "That page was not found.")
        if not target.is_file():
            raise ApiError(404, "not_found", "That file was not found.")
        content_type = mimetypes.guess_type(target)[0] or "application/octet-stream"
        if content_type.startswith("text/") or content_type in {"application/javascript", "image/svg+xml"}:
            content_type += "; charset=utf-8"
        self.emit(200, target.read_bytes(), content_type)

    def read_json(self, limit=65_536):
        if self.headers.get_content_type() != "application/json":
            raise ApiError(415, "invalid_content_type", "Send a JSON request.")
        size = self.headers.get("Content-Length", "")
        if not size.isascii() or not size.isdecimal() or len(size) > 7 or not 0 < int(size) <= limit:
            raise ApiError(400, "invalid_body", "Send a valid JSON object.")
        try:
            value = json.loads(self.rfile.read(int(size)))
        except (UnicodeDecodeError, ValueError, RecursionError):
            raise ApiError(400, "invalid_body", "Send a valid JSON object.") from None
        if not isinstance(value, dict):
            raise ApiError(400, "invalid_body", "Send a valid JSON object.")
        return value

    def session_token(self):
        cookie = SimpleCookie()
        cookie.load(self.headers.get("Cookie", ""))
        name = self.cookie_name()
        return cookie[name].value if name in cookie else None

    def cookie_name(self):
        return STUDY_COOKIE if self.headers.get("X-Author-Mode") == "research" else COOKIE

    def cookie_header(self, token):
        cookie = SimpleCookie()
        name = self.cookie_name()
        cookie[name] = token
        value = cookie[name]
        value["path"] = "/"
        value["httponly"] = True
        value["samesite"] = "Lax"
        value["max-age"] = 30 * 86_400 if token else 0
        if os.environ.get("AUTHOR_SECURE_COOKIE") == "1" or self.headers.get("X-Forwarded-Proto") == "https":
            value["secure"] = True
        return ("Set-Cookie", value.OutputString())

    def api(self, path):
        if path == "/api/study" and self.command in {"GET", "HEAD"}:
            with self.server.store.connection() as connection:
                config, _ = study.current_study(connection, self.server)
            self.json(config)
            return
        if path in {"/api/state", "/api/report"} and self.command in {"GET", "HEAD"}:
            with self.server.store.session(self.session_token()) as session:
                report = path == "/api/report"
                if report and session.phase != "finished":
                    raise ApiError(409, "report_sealed", "Finish the shift before opening the report.")
                self.json(session.view(report))
            return
        if self.command != "POST":
            raise ApiError(405, "method_not_allowed", "Use the method supported by this action.")
        body = self.read_json()
        if path == "/api/start":
            self.start_session(body)
        elif path == "/api/reset":
            self.json({"ok": True}, headers=[self.cookie_header("")])
        elif path == "/api/withdraw":
            if body.get("confirm") is not True:
                raise ApiError(400, "confirm_withdrawal", "Confirm withdrawal before continuing.")
            with self.server.store.session(self.session_token(), write=True) as session:
                if session.progress["mode"] != "research":
                    raise ApiError(409, "withdrawal_unavailable", "Only study sessions can be withdrawn.")
                session.progress.update(withdrawn=True, draft=None)
            self.json({"ok": True}, headers=[self.cookie_header("")])
        elif path == "/api/bug":
            description = body.get("description")
            if not isinstance(description, str) or not 1 <= len(description.strip()) <= 500:
                raise ApiError(400, "invalid_description", "Enter a description of up to 500 characters.")
            with self.server.store.connection(write=True) as connection:
                connection.execute("INSERT INTO bugs (description, created_at) VALUES (?, ?)", (description.strip(), now()))
            self.json({"ok": True}, 201)
        elif path in {"/api/progress", "/api/response", "/api/shift"}:
            with self.server.store.session(self.session_token(), write=True) as session:
                if path == "/api/progress":
                    session.save_draft(body)
                elif path == "/api/response":
                    session.submit(body)
                else:
                    session.act(body.get("action"))
                state = session.view()
            self.json(state)
        else:
            raise ApiError(404, "not_found", "That action was not found.")

    def start_session(self, body):
        mode = body.get("mode", "immersive")
        if mode not in ("immersive", "research"):
            raise ApiError(400, "invalid_mode", "Choose story or research mode.")
        if mode != "research" and self.cookie_name() == STUDY_COOKIE:
            raise ApiError(400, "invalid_mode", "Use a separate browser session for the story.")
        if mode == "research":
            with self.server.store.connection() as connection:
                config, corpus = study.current_study(connection, self.server)
            if any(body.get(key, config[key]) != config[key] for key in ("dataset", "version")):
                raise ApiError(409, "study_changed", "The study has changed. Reload before consenting.")
            dataset = config["dataset"]
            if dataset != "demo" and (body.get("consent") is not True or body.get("version") != config["version"]):
                raise ApiError(403, "consent_required", "Please read and accept the current participant information.")
        else:
            corpus = self.server.demo
            dataset = "immersive"
            config = study.study_config(dataset, corpus, 12)
        if body.get("restart") is False:
            try:
                with self.server.store.session(self.session_token()) as existing:
                    if mode == existing.progress["mode"] and dataset == existing.progress["dataset"]:
                        self.json(existing.view())
                        return
            except ApiError as error:
                if error.status != 404:
                    raise
        assigned = assign_documents(corpus, pairs=config["length"] // 2, core_pairs=5 if mode == "immersive" else None)
        token, session = self.server.store.create(assigned, mode, dataset, config["version"], config["information"])
        self.json(session.view(), headers=[self.cookie_header(token)])

    def admin(self, path, query):
        expected = self.server.admin_password
        if not expected:
            raise ApiError(404, "not_found", "That page was not found.")
        header = self.headers.get("Authorization", "").split()
        provided = b""
        if len(header) == 2 and header[0].lower() == "basic":
            try:
                provided = base64.b64decode(header[1], validate=True)
            except (binascii.Error, ValueError):
                pass
        if not secrets.compare_digest(provided, b"admin:" + expected.encode()):
            self.json({"error": "Administrator sign-in required."}, 401, [("WWW-Authenticate", 'Basic realm="Author Unknown"')])
            return
        if self.command == "POST":
            if self.headers.get("X-Author-Admin") != "1" or self.headers.get("Sec-Fetch-Site", "same-origin") == "cross-site":
                raise ApiError(403, "invalid_origin", "Use the administration interface.")
            body = self.read_json(limit=4_000_000)
            try:
                with self.server.store.connection(write=True) as connection:
                    if path == "/admin/documents":
                        study.save_documents(connection, body)
                    elif path == "/admin/import":
                        study.save_documents(connection, study.parse_import(body))
                    elif path == "/admin/release":
                        study.release(connection, body, self.server.approved)
                    else:
                        raise ApiError(404, "not_found", "Unknown administration endpoint.")
            except (ValueError, csv.Error, RecursionError) as error:
                raise ApiError(400, "invalid_study", str(error)) from None
            self.json({"ok": True})
            return
        pages = {
            "/admin": ("index.html", "text/html"), "/admin/": ("index.html", "text/html"),
            "/admin/panel.js": ("panel.js", "text/javascript"), "/admin/panel.css": ("panel.css", "text/css"),
        }
        if path in pages:
            filename, content_type = pages[path]
            policy = "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'"
            self.emit(200, (ROOT / "admin" / filename).read_bytes(), content_type + "; charset=utf-8",
                      [("Content-Security-Policy", policy), ("X-Frame-Options", "DENY")])
            return
        dataset = query.get("dataset", ["research"])[0]
        if dataset not in study.DATASETS:
            raise ApiError(400, "invalid_dataset", "Select an available dataset.")
        version = query.get("version", [""])[0]
        with self.server.store.connection() as connection:
            if path == "/admin/library":
                config, _ = study.current_study(connection, self.server)
                self.json({
                    "documents": study.latest_documents(connection), "study": config, "approved": self.server.approved,
                    "history": [json.loads(row[0]) for row in connection.execute(
                        "SELECT document FROM revisions WHERE identifier = ? ORDER BY revision DESC",
                        (query.get("id", [""])[0],),
                    )],
                    "releases": [
                        {"version": number, "dataset": condition, "length": length, "createdAt": created}
                        for number, condition, length, created in connection.execute(
                            "SELECT version,dataset,length,created_at FROM releases ORDER BY version DESC")
                    ],
                })
                return
            if path == "/admin/corpus":
                if version:
                    row = connection.execute("SELECT corpus FROM releases WHERE version = ?", (version,)).fetchone()
                    if row is None:
                        raise ApiError(404, "not_found", "Unknown corpus version.")
                    documents = json.loads(row[0])
                else:
                    documents = study.latest_documents(connection)
                self.download(query, "corpus", documents, study.CORPUS_FIELDS + ("revision",), documents)
                return
            if path in ("/admin/export", "/admin/results", "/admin/rates"):
                block = query.get("block", [""])[0]
                if block and (dataset != "immersive" or block not in ("core", "optional")):
                    raise ApiError(400, "invalid_block", "Choose a gameplay block.")
                records, participants = study.observations(connection, dataset, version, block)
                if path == "/admin/export":
                    self.download(query, dataset, records, study.EXPORT_FIELDS, {"dataset": dataset, "rows": records})
                    return
                summary = study.summarize(records)
                if path == "/admin/rates":
                    self.download(query, dataset + "-tokens", summary["rates"],
                                  ("word", "label", "exposures", "selections", "rate"), summary["rates"])
                    return
                for record in records:
                    record["segments"] = segments(record["text"])
                self.json({"rows": records, "participants": participants, **summary})
                return
            if path == "/admin/bugs":
                self.json([{"description": row[0], "createdAt": row[1]} for row in connection.execute(
                    "SELECT description,created_at FROM bugs ORDER BY id DESC LIMIT 100"
                )])
                return
        raise ApiError(404, "not_found", "Unknown administration endpoint.")

    def download(self, query, name, records, fields, payload):
        fmt = query.get("format", ["json"])[0]
        if fmt not in ("csv", "json"):
            raise ApiError(400, "invalid_format", "Choose CSV or JSON.")
        headers = [("Content-Disposition", f'attachment; filename="author-unknown-{name}.{fmt}"')]
        if fmt == "csv":
            self.emit(200, study.csv_bytes(records, fields), "text/csv; charset=utf-8", headers)
        else:
            self.json(payload, headers=headers)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=3000)
    parser.add_argument("--database", default=os.environ.get("AUTHOR_DATABASE", ROOT / "instance" / "author-unknown.sqlite3"))
    args = parser.parse_args()
    with GameServer((args.host, args.port), args.database) as server:
        print(f"AUTHOR UNKNOWN. listening on http://{args.host}:{server.server_port}", flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()

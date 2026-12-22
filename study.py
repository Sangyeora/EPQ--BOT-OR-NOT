"""Immutable study releases, administrative analysis and lossless JSON exports."""

import csv
import hashlib
import io
import json
from collections import Counter
from datetime import datetime, timezone

from corpus import WORD_PATTERN, normalize_record, validate_pairs

SCHEMA = """
CREATE TABLE IF NOT EXISTS revisions (
    identifier TEXT NOT NULL, revision INTEGER NOT NULL, document TEXT NOT NULL,
    created_at TEXT NOT NULL, PRIMARY KEY(identifier,revision)
);
CREATE TABLE IF NOT EXISTS releases (
    version INTEGER PRIMARY KEY, dataset TEXT NOT NULL, length INTEGER NOT NULL,
    information TEXT NOT NULL, corpus TEXT NOT NULL, created_at TEXT NOT NULL
);
"""
DATASETS = ("research", "pilot", "demo", "immersive")
CORPUS_FIELDS = ("id", "pair", "label", "text", "citation", "provenance", "permissions", "generation")
EXPORT_FIELDS = (
    "session", "dataset", "mode", "version", "completed", "startedAt", "order", "block",
    "documentId", "revision", "pair", "text", "label", "decision", "correct", "evidence",
    "selectedWords", "phrases", "evidenceKinds", "noSpecificCue", "responseTimeMs",
    "timingMethod", "submittedAt",
)


def now():
    return datetime.now(timezone.utc).isoformat(timespec="milliseconds")


def study_config(dataset, documents, length, information="", version=None):
    if version is None:
        body = json.dumps([documents, length, information], sort_keys=True)
        version = dataset + "-" + hashlib.sha256(body.encode()).hexdigest()[:16]
    return {"dataset": dataset, "length": length, "information": information, "version": version}


def current_study(connection, server):
    row = connection.execute(
        "SELECT version, dataset, length, information, corpus FROM releases ORDER BY version DESC LIMIT 1"
    ).fetchone()
    if row is not None:
        version, dataset, length, information, corpus = row
        if dataset == "pilot" or (dataset == "research" and server.approved):
            return study_config(dataset, None, length, information, str(version)), json.loads(corpus)
    elif server.research is not None:
        return study_config("research", server.research, 10, server.information), server.research
    return study_config("demo", server.demo, 12), server.demo


def latest_documents(connection):
    rows = connection.execute("""
        SELECT document FROM revisions AS r
        WHERE r.revision = (SELECT max(revision) FROM revisions WHERE identifier = r.identifier)
        ORDER BY identifier
    """)
    return [json.loads(row[0]) for row in rows]


def save_documents(connection, body):
    # A batch is all-or-nothing. Unknown IDs start at revision 1.
    items = body.get("documents")
    if not isinstance(items, list) or not items:
        raise ValueError("Supply one or more documents.")
    seen = set()
    existing = {item["id"]: item for item in latest_documents(connection)}
    for raw in items:
        doc = normalize_record(raw)
        key = doc["id"]
        if key in seen:
            raise ValueError(f"Repeated ID in import: {key}")
        seen.add(key)
        previous = existing.get(key, {})
        rev = previous.get("revision", 0)
        if raw.get("revision", 0) != rev:
            raise ValueError(f"{key} already exists or changed. Load its current revision before editing.")
        doc["revision"] = rev + 1
        connection.execute("INSERT INTO revisions VALUES (?, ?, ?, ?)", (key, rev + 1, json.dumps(doc), now()))


def release(connection, body, approved):
    dataset = body.get("dataset")
    if dataset not in ("research", "pilot", "demo"):
        raise ValueError("Choose research, pilot or demo.")
    if dataset == "research" and not approved:
        raise ValueError("Formal deployment requires an approved configuration on the server.")
    if dataset == "demo":
        # Explicitly close new enrolments without affecting active participants.
        length, information, documents = 0, "", []
    else:
        length = body.get("length", 10)
        if type(length) is not int or length < 2 or length % 2:
            raise ValueError("Choose an even number of at least two documents.")
        information = body.get("information")
        if not isinstance(information, str) or not information.strip():
            raise ValueError("Enter the participant information and consent wording.")
        revisions = body.get("revisions")
        if not isinstance(revisions, dict) or not revisions:
            raise ValueError("Select the documents to include in this release.")
        documents = [item for item in latest_documents(connection) if item["id"] in revisions]
        if revisions != {item["id"]: item["revision"] for item in documents}:
            raise ValueError("Your draft changed. Reload and review the selected documents.")
        validate_pairs(documents, length // 2)
        if dataset == "research":
            for item in documents:
                if item["label"] == "Human" and not (item["permissions"] and (item["citation"] or item["provenance"])):
                    raise ValueError(f"Record provenance and permissions for {item['id']}.")
                if item["label"] == "AI" and not item["generation"]:
                    raise ValueError(f"Record the model and generation settings for {item['id']}.")
    connection.execute(
        "INSERT INTO releases (dataset,length,information,corpus,created_at) VALUES (?,?,?,?,?)",
        (dataset, length, information, json.dumps(documents), now()),
    )


def csv_bytes(rows, fields):
    buffer = io.StringIO(newline="")
    writer = csv.DictWriter(buffer, fieldnames=fields, extrasaction="ignore")
    writer.writeheader()
    for row in rows:
        values = {}
        for key, value in row.items():
            if isinstance(value, (list, dict)):
                value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
            # Never allow user-supplied cells to become spreadsheet formulas.
            if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
                value = "'" + value
            values[key] = value
        writer.writerow(values)
    return buffer.getvalue().encode("utf-8")


def parse_import(body):
    raw = body.get("content")
    if not isinstance(raw, str):
        raise ValueError("Supply CSV or JSON text.")
    raw = raw.lstrip("\ufeff")
    if body.get("format") == "csv":
        reader = csv.DictReader(io.StringIO(raw, newline=""), strict=True)
        if not reader.fieldnames or not {"id", "pair", "text", "label"} <= set(reader.fieldnames):
            raise ValueError("CSV must include the id, pair, text and label columns.")
        items = []
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f"Incorrect column count at row {reader.line_num}.")
            row["citation"] = json.loads(row.get("citation") or "null")
            items.append(row)
    elif body.get("format") == "json":
        items = json.loads(raw)
    else:
        raise ValueError("Choose CSV or JSON.")
    if not isinstance(items, list) or not all(isinstance(doc, dict) for doc in items):
        raise ValueError("Expected an array of document records.")
    # Imports are append-only. Existing records must be edited explicitly.
    return {"documents": [{k: v for k, v in item.items() if k in CORPUS_FIELDS} for item in items]}


def evidence_details(text, indices):
    """Export exact surface forms and contiguous spans without losing punctuation."""
    matches = list(WORD_PATTERN.finditer(text))
    words, phrases = [], []
    for index in indices:
        match = matches[index]
        words.append(match.group())
        if phrases and phrases[-1]["end"] == index - 1:
            phrases[-1]["end"] = index
        else:
            phrases.append({"start": index, "end": index})
    for phrase in phrases:
        phrase["text"] = text[matches[phrase["start"]].start():matches[phrase["end"]].end()]
    return words, phrases


def observations(connection, dataset, version="", block=""):
    rows, participants = [], []
    # Never mix immersive practice, study demos, pilots and formal observations.
    cursor = connection.execute("SELECT id, documents, progress, created_at FROM sessions ORDER BY created_at")
    for key, snapshot, progress, created in cursor:
        state = json.loads(progress)
        condition = "immersive" if state["mode"] == "immersive" else state["dataset"]
        release_id = state.get("version", "legacy")
        if state.get("withdrawn") or condition != dataset or (version and version != release_id):
            continue
        documents = json.loads(snapshot)
        session = {
            "session": key[:20], "dataset": condition, "mode": state["mode"], "version": release_id,
            "completed": state["finished"], "startedAt": created,
        }
        if block == "optional" and len(state["decisions"]) <= 10:
            continue
        participants.append({**session, "reviewed": len(state["decisions"]), "total": len(documents)})
        if dataset in ("research", "pilot") and not state["finished"]:
            continue
        for doc, verdict in zip(documents, state["decisions"]):
            section = "optional" if condition == "immersive" and doc["order"] > 10 else "core"
            if block and section != block:
                continue
            choice = verdict["decision"]
            words, phrases = evidence_details(doc["text"], verdict["evidence"])
            rows.append({
                **session, "order": doc["order"], "documentId": doc["documentId"],
                "block": section,
                "revision": doc.get("revision"), "pair": doc.get("pair"), "label": doc["label"],
                "text": doc["text"], **verdict, "selectedWords": words, "phrases": phrases,
                "correct": None if choice == "Unsure" else choice == doc["label"],
                "timingMethod": verdict.get("timingMethod", "server_elapsed"),
            })
    return rows, participants


def summarize(rows):
    counts = Counter()
    exposures, selections = Counter(), Counter()
    for row in rows:
        label, decision = row["label"], row["decision"]
        if decision == "Unsure":
            counts["unsure"] += 1
        elif label == decision:
            counts["correct"] += 1
        else:
            counts["falsePositive" if decision == "AI" else "falseNegative"] += 1
        marks = set(row["evidence"])
        for index, match in enumerate(WORD_PATTERN.finditer(row["text"])):
            key = (match.group().casefold(), label)
            exposures[key] += 1
            if index in marks:
                selections[key] += 1
    rates = [
        {"word": key[0], "label": key[1], "exposures": total, "selections": selections[key], "rate": selections[key] / total}
        for key, total in exposures.most_common()
    ]
    judged = len(rows) - counts["unsure"]
    return {
        "judged": judged, "correct": counts["correct"], "unsure": counts["unsure"],
        "falsePositive": counts["falsePositive"], "falseNegative": counts["falseNegative"],
        "accuracy": counts["correct"] / judged if judged else None, "rates": rates,
    }

"""Validate matched records and draw condition-balanced blocks without replacement."""

import json
import re
from pathlib import Path
from random import SystemRandom
from urllib.parse import urlsplit

DEMO_CORPUS = Path(__file__).resolve().parent / "data" / "practice.json"
CASE_PAIRS = 6
LABELS = {"AI", "Human"}
WORD_PATTERN = re.compile(r"[^\W\d_]+(?:[’'-][^\W\d_]+)*|\d+", re.UNICODE)


def _text(record, field, *, optional=False):
    value = record.get(field, "")
    if not isinstance(value, str) or (not optional and not value.strip()) or "\0" in value:
        raise ValueError(f"Corpus field {field!r} must be text.")
    return value.strip()


def _read_citation(value):
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ValueError("Corpus citations must be objects or null.")
    title = _text(value, "title")
    url = _text(value, "url")
    parts = urlsplit(url)
    if parts.scheme != "https" or not parts.hostname or parts.username is not None:
        raise ValueError("A corpus citation must use an HTTPS source URL.")
    return {"title": title, "url": url}


def normalize_record(record):
    if not isinstance(record, dict):
        raise ValueError("Each corpus document must be an object.")
    item = {name: _text(record, name) for name in ("id", "pair", "text", "label")}
    if item["label"] not in LABELS:
        raise ValueError("Corpus labels must be AI or Human.")
    if not WORD_PATTERN.search(item["text"]):
        raise ValueError("Each document needs at least one word.")
    item["citation"] = _read_citation(record.get("citation"))
    for name in ("provenance", "permissions", "generation"):
        item[name] = _text(record, name, optional=True)
    return item


def validate_pairs(documents, pairs):
    identifiers = set()
    labels_by_pair = {}
    for record in documents:
        identifier, pair, label = record["id"], record["pair"], record["label"]
        if identifier in identifiers:
            raise ValueError(f"Duplicate document ID {identifier!r}.")
        labels = labels_by_pair.setdefault(pair, set())
        if label in labels:
            raise ValueError(f"Duplicate label {label} in pair {pair!r}.")
        identifiers.add(identifier)
        labels.add(label)
    if any(labels != LABELS for labels in labels_by_pair.values()):
        raise ValueError("Each corpus pair must contain one AI text and one human text.")
    if len(labels_by_pair) < pairs:
        raise ValueError(f"The corpus requires at least {pairs} matched pairs.")


def load_corpus(path=None, pairs=CASE_PAIRS):
    with Path(path or DEMO_CORPUS).open(encoding="utf-8") as file:
        records = json.load(file)
    if not isinstance(records, list):
        raise ValueError("The corpus must be a list of documents.")
    documents = [normalize_record(record) for record in records]
    validate_pairs(documents, pairs)
    return documents


def assign_documents(documents, pairs=CASE_PAIRS, *, core_pairs=None):
    """Shuffle the core and optional blocks separately so both remain balanced."""
    documents_by_pair = {}
    for document in documents:
        documents_by_pair.setdefault(document["pair"], []).append(document)
    rng = SystemRandom()
    selected = rng.sample(list(documents_by_pair), pairs)
    result = []
    for block in (selected[:core_pairs], selected[core_pairs:] if core_pairs else []):
        cases = [document for pair in block for document in documents_by_pair[pair]]
        rng.shuffle(cases)
        result.extend(cases)
    return result


def assign_actors(total):
    """Shuffle without reference to texts, authors or decisions."""
    rng = SystemRandom()
    actors = []
    while len(actors) < total:
        bag = list(range(1, 7))
        rng.shuffle(bag)
        while actors and bag[0] == actors[-1]:
            rng.shuffle(bag)
        actors.extend(bag)
    return actors[:total]

import math
import os
import re
from collections import defaultdict
from datetime import date, datetime
from functools import lru_cache

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

from download_model import ROOT

LABELS = ("contradiction", "verified", "unsupported")
PRIORITY = ("verified", "unsupported", "outdated", "contradiction")
AUTHORITY = {"Reference": 1, "Standard": 2, "Official": 3}

compact = os.getenv("TRUTHSYNC_PUBLIC_DEMO") == "1"
options = ort.SessionOptions()
options.intra_op_num_threads = 1 if compact else 2
if compact:
    options.enable_cpu_mem_arena = False
    options.enable_mem_pattern = False

# Load the larger graph before allocating tokenizers to reduce peak memory.
encoder = ort.InferenceSession(str(ROOT / "embed.onnx"), options, providers=["CPUExecutionProvider"])
model = ort.InferenceSession(str(ROOT / "model.onnx"), options, providers=["CPUExecutionProvider"])
tokenizer = Tokenizer.from_file(str(ROOT / "tokenizer.json"))
if compact:
    from sentencepiece import SentencePieceProcessor

    pieces = SentencePieceProcessor(model_file=str(ROOT / "sentencepiece.bpe.model"))
else:
    vectorizer = Tokenizer.from_file(str(ROOT / "embed.json"))
    vectorizer.enable_truncation(max_length=128)


def embedding_ids(text):
    if not compact:
        return vectorizer.encode(text).ids
    # XLM-R reserves 0/1/2/3 for start, padding, end and unknown.
    return [0, *(i + 1 if i else 3 for i in pieces.encode(text)[:126]), 2]


@lru_cache(maxsize=512 if compact else 8192)
def embed(text):
    ids = embedding_ids(text)
    features = {
        "input_ids": ids,
        "attention_mask": [1] * len(ids),
        "token_type_ids": [0] * len(ids),
    }
    vector = encoder.run(
        None, {key: np.array([value], dtype=np.int64) for key, value in features.items()}
    )[0][0].mean(axis=0)
    return vector / max(np.linalg.norm(vector), 1e-9)


@lru_cache(maxsize=1024 if compact else 8192)
def infer(premise, hypothesis):
    pair = tokenizer.encode(premise, hypothesis)
    if len(pair.ids) > 512:
        return "unsupported", 0
    features = {
        "input_ids": pair.ids,
        "attention_mask": pair.attention_mask,
        "token_type_ids": pair.type_ids,
    }
    logits = model.run(
        None, {i.name: np.array([features[i.name]], dtype=np.int64) for i in model.get_inputs()}
    )[0][0]
    scores = np.exp(logits - logits.max())
    return LABELS[int(scores.argmax())], float(scores.max() / scores.sum())


STOP = set(
    """a an are for have that at as the when shall if your you from has yes also all per
is in it be of each must by every do does can may could should to after before up on this within
we our with under during no not only than get will and or i there their they was were now request
period window policy available allowed time need apply valid receive limit maximum minimum days day
month months year years minute minutes hour hours week weeks business working calendar""".split()
)
ALIASES = {
    "returns": "return",
    "reimbursement": "refund",
    "refunded": "refund",
    "refundable": "refund",
    "shipping": "ship",
    "ships": "ship",
    "delivery": "ship",
    "delivered": "ship",
    "employees": "employee",
    "staff": "employee",
    "workers": "employee",
    "clients": "customer",
    "cancellations": "cancel",
    "cancelled": "cancel",
    "canceled": "cancel",
    "cancellation": "cancel",
    "passwords": "password",
    "warranties": "warranty",
    "purchases": "purchase",
    "resets": "reset",
    "requests": "request",
    "refunds": "refund",
    "processing": "process",
    "processed": "process",
    "borrowed": "borrow",
    "loaned": "borrow",
    "loan": "borrow",
}
NUM = re.compile(r"[$£€₹]?\d+(?:[,.]\d+)*%?")
MONTH = r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
DAY = r"\d{1,2}(?:st|nd|rd|th)?"
DATE = re.compile(
    rf"\b(?:as of|in|during|on)\s+(\d{{4}}-\d\d-\d\d|(?:{DAY}\s+{MONTH}|{MONTH}(?:\s+{DAY})?),?\s+\d{{4}})\b",
    re.I,
)
BUSINESS = re.compile(r"\b(?:business|working)[ -]days?\b", re.I)
UNIT = re.compile(r"\b(day|week|month|year|hour|minute|second|gb|mb|kg|mile)s?\b", re.I)
NUMBERS = "zero one two three four five six seven eight nine ten eleven twelve".split()
DURATION = re.compile(
    r"(?<![.\d])\b(\d{1,6}|" + "|".join(NUMBERS) + r")\s+(weeks?|years?|months?|days?)\b", re.I
)


def normalize_duration(match):
    number, unit = match[1].lower(), match[2].lower().rstrip("s")
    value = int(number) if number.isdecimal() else NUMBERS.index(number)
    if unit == "year":
        return f"{value * 12} months"
    if unit == "week":
        return f"{value * 7} days"
    return f"{value} {unit}{'s' if value != 1 else ''}"


def terms(text):
    text = re.sub(r"\bcheck(?:ed|ing)? out\b", "borrow", text, flags=re.I)
    words = (ALIASES.get(w, w) for w in re.findall(r"[^\W\d_]+", text.casefold()))
    return frozenset(
        w[:-1] if len(w) > 4 and w.endswith("s") and not w.endswith("ss") else w
        for w in words
        if w not in STOP
    )


def split(text):
    return [s.strip(" \t•") for s in re.split(r"(?<=[.!?])\s+|[\r\n;]+", text) if s.strip(" \t•")]


def claims(text):
    parts = []
    for line in split(text):
        parts.extend(
            re.split(
                r",?\s+(?:and|but|while)\s+(?=(?:you|we|they|the|all|[A-Z]\w+)\s+\w+|"
                r"\w+\s+(?:is|are|must|can|takes?|costs?|requires?)\b)",
                line,
            )
        )
    if not parts or len(parts) > 40 or any(len(p) > 1000 for p in parts):
        raise ValueError("Use 1–40 short statements, each at most 1,000 characters.")
    return parts


def contextualize(text, day):
    match = DATE.search(text)
    if match:
        value = match[1]
        try:
            if "-" in value:
                day = date.fromisoformat(value).isoformat()
            else:
                parts = re.sub(r"(?<=\d)(?:st|nd|rd|th)\b|,", "", value, flags=re.I).split()
                month = next(p for p in parts if p.isalpha())
                parts.remove(month)
                day = date(
                    int(parts[-1]),
                    datetime.strptime(month[:3], "%b").month,
                    int(parts[0]) if len(parts) == 2 else 1,
                ).isoformat()
            text = (text[: match.start()] + text[match.end() :]).strip(" ,")
        except ValueError:
            raise ValueError("Invalid date in response.") from None
    return text, day


def is_active(doc, day):
    return doc["effective"] <= day and (not doc["until"] or day < doc["until"])


def versions(rows):
    result = []
    next_start = {}
    for row in sorted(rows, key=lambda item: item["effective"], reverse=True):
        key = row["title"].casefold()
        ends = [d for d in (row["expires"], next_start.get(key)) if d]
        result.append(dict(row, until=min(ends) if ends else None))
        next_start[key] = row["effective"]
    return result


def relation(evidence, text):
    evidence = DURATION.sub(normalize_duration, evidence)
    text = DURATION.sub(normalize_duration, text)
    if evidence.casefold().strip(".") == text.casefold().strip("."):
        return "verified", 1.0
    if bool(BUSINESS.search(text)) != bool(BUSINESS.search(evidence)):
        return "unsupported", 0
    if ("in advance" in text.lower()) != ("in advance" in evidence.lower()):
        return "unsupported", 0
    if "refund" in terms(text) and ("process" in terms(text)) != ("process" in terms(evidence)):
        return "unsupported", 0
    label, score = infer(evidence, text)
    if not score:
        return "unsupported", 0
    a, b = NUM.findall(evidence), NUM.findall(text)
    units = [UNIT.findall(s.lower()) for s in (evidence, text)]
    same_quantity = len(a) == 1 and a == b and units[0] == units[1] and terms(evidence) == terms(text)
    if a and b and len(a) == len(b) == 1 and (a != b or (all(units) and units[0] != units[1])):
        if label == "contradiction" or (units[0] == units[1] and terms(evidence) == terms(text)):
            return "contradiction", max(score if label == "contradiction" else 0, 0.9)
        return "unsupported", 0
    if b and not all(n in a for n in b) and label == "verified":
        return "unsupported", 0
    if score < (0.55 if same_quantity and label == "verified" else 0.70):
        return "unsupported", 0
    return label, score


class Knowledge:
    """An inverted index over immutable evidence sentences, including historical versions."""

    def __init__(self, rows, mode="hybrid"):
        self.mode = mode
        self.docs = versions(rows)
        self.entries = []
        self.index = defaultdict(list)
        for doc in self.docs:
            for n, statement in enumerate(split(doc["body"]), 1):
                words = terms(statement)
                for w in words:
                    self.index[w].append(len(self.entries))
                self.entries.append((doc, n, statement, words))
        self.vectors = np.asarray([embed(e[2]) for e in self.entries]) if mode != "keyword" else None

    def retrieve(self, text, day, history=False, baseline=False):
        words = terms(text)
        ids = set(i for w in words for i in self.index.get(w, ()))
        semantic = None
        if self.entries and self.mode != "keyword" and not baseline:
            semantic = self.vectors @ embed(text)
            if self.mode == "semantic":
                ids.clear()
            ids.update(np.flatnonzero(semantic >= 0.66).tolist())
        matches = []
        # A fixed candidate order makes equal scores reproducible across Python hash seeds.
        for i in sorted(ids):
            doc, n, sentence, keys = self.entries[i]
            if not baseline and (doc["effective"] > day or is_active(doc, day) == history):
                continue
            lexical = len(words & keys) / math.sqrt(max(1, len(words) * len(keys)))
            similarity = lexical
            if semantic is not None:
                score = float(semantic[i])
                if self.mode == "semantic":
                    similarity = score
                elif score >= 0.66 or lexical >= 0.4:
                    similarity = max(0.4, 0.58 * lexical + 0.42 * score, score * 0.85)
            if similarity >= 0.4 or baseline:
                citation = {k: doc[k] for k in ("id", "title", "version", "effective", "authority")}
                matches.append((min(1, similarity), dict(citation, sentence=n, quote=sentence)))
        return sorted(matches, key=lambda pair: pair[0], reverse=True)

    def baseline(self, text):
        matches = self.retrieve(text, None, baseline=True)
        return infer(matches[0][1]["quote"], text)[0] if matches else "unsupported"

    def dated_baseline(self, text, day):
        text, day = contextualize(text, day)
        hits = self.retrieve(text, day)
        if not hits:
            return "unsupported"
        label = infer(hits[0][1]["quote"], text)[0]
        if label == "contradiction":
            older = self.retrieve(text, day, history=True)
            if older and infer(older[0][1]["quote"], text)[0] == "verified":
                return "outdated"
        return label

    def check(self, raw, day):
        text, day = contextualize(raw, day)
        result = dict(
            text=raw,
            day=day,
            status="unsupported",
            confidence=0,
            citations=[],
            correction=None,
            conflict=False,
            reason="No active source sufficiently supports this claim.",
            matched=0,
            examined=0,
            explicit_date=bool(DATE.search(raw)),
        )
        if DATE.search(text):
            result["reason"] = "Multiple dates in one claim. Split the statement by date for review."
            return result
        hits = []
        candidates = self.retrieve(text, day)
        result["matched"] = len(candidates)
        # Keep independent evidence slots per authority so repeated FAQs cannot crowd out policy.
        seen = defaultdict(set)
        for sim, cite in candidates:
            if sim < 0.65 * candidates[0][0] and cite["authority"] == candidates[0][1]["authority"]:
                continue
            rank = AUTHORITY[cite["authority"]]
            if cite["quote"] in seen[rank] or len(seen[rank]) >= 6:
                continue
            seen[rank].add(cite["quote"])
            result["examined"] += 1
            label, score = relation(cite["quote"], text)
            if label != "unsupported":
                hits.append((rank, sim, cite, label, score))
        hits.sort(key=lambda h: (h[0], h[1]), reverse=True)
        if hits:
            rank, sim, primary, label, score = hits[0]
            result["citations"].append(primary)
            opposing = next(
                (
                    h
                    for h in hits[1:]
                    if h[2]["id"] != primary["id"]
                    and relation(h[2]["quote"], primary["quote"])[0] == "contradiction"
                ),
                None,
            )
            if opposing:
                result["citations"].append(opposing[2])
                result["conflict"] = True
                if opposing[0] == rank:
                    result["reason"] = (
                        "Equally authoritative sources disagree. A reviewer must resolve this conflict."
                    )
                    return result
            result.update(
                status=label,
                confidence=round(100 * score * (0.8 + 0.2 * sim) * (0.7 + 0.1 * rank)),
                reason="Supported by active evidence."
                if label == "verified"
                else "The active source contradicts this statement.",
            )
            if label == "verified":
                return result
            result["correction"] = (f"As of {day}, " if result["explicit_date"] else "") + primary[
                "quote"
            ]
        for _, old in self.retrieve(text, day, history=True):
            if hits and old["title"].casefold() != primary["title"].casefold():
                continue
            label, score = relation(old["quote"], text)
            if label == "verified":
                result["citations"].append(dict(old, historical=True))
                if hits:
                    result.update(
                        status="outdated",
                        confidence=min(result["confidence"], round(100 * score)),
                        reason="An earlier version supported this claim. The policy has changed.",
                    )
                else:
                    result["reason"] = (
                        "Only historical evidence is available. No active source confirms the claim."
                    )
                break
        return result

    def verify(self, text, day):
        details = [self.check(line, day) for line in claims(text)]
        return summarize(details)

    @lru_cache(maxsize=8)
    def conflicts(self, day):
        pairs = []
        seen = set()
        for doc, n, sentence, _ in self.entries:
            if not is_active(doc, day):
                continue
            for sim, other in self.retrieve(sentence, day)[:8]:
                key = tuple(sorted(((doc["id"], n), (other["id"], other["sentence"]))))
                if sim < 0.5 or key in seen or doc["id"] == other["id"]:
                    continue
                seen.add(key)
                if relation(other["quote"], sentence)[0] == "contradiction":
                    first = {k: doc[k] for k in ("id", "title", "version", "effective", "authority")}
                    pairs.append([dict(first, quote=sentence, sentence=n), other])
        return pairs


def summarize(details):
    supported = [c["confidence"] for c in details if c["status"] != "unsupported"]
    return dict(
        status=max((c["status"] for c in details), key=PRIORITY.index),
        confidence=round(sum(supported) / len(supported)) if supported else 0,
        coverage=round(100 * len(supported) / len(details)),
        claims=details,
    )

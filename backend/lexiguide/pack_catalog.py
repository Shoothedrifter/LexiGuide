"""Single server registry for version-pinned practice, legacy checks and unseen forms."""
from dataclasses import dataclass, replace
from datetime import date
import json
from pathlib import Path
import re
from types import MappingProxyType
from typing import Annotated, Literal
import unicodedata

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from .consents import has_consent, is_guardian, is_synthetic, is_teacher
from .content.legacy import legacy_sources
from .identity import principal_for


ROOT = Path(__file__).parent / "content"
SKILLS = ("explicit-evidence", "context-meaning", "inference")
PROBES = ("baseline", "weekly", "weekly-2", "weekly-3", "weekly-4", "weekly-5", "endline")
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]
Id = Annotated[str, StringConstraints(pattern=r"^[a-z0-9][a-z0-9-]*$")]


class Record(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class Words(Record):
    en: Text
    zh: Text


class Gloss(Record):
    term: Text
    meaning: Text
    chinese: Text


class Sentence(Record):
    id: Id
    paragraph: int = Field(ge=1)
    text: Text


class Question(Record):
    id: Id
    skillId: Literal["explicit-evidence", "context-meaning", "inference"]
    ask: Words
    rephrase: Words
    evidence: list[Id] = Field(min_length=1)
    reasons: list[Text] = Field(min_length=1)
    hints: list[Words] = Field(min_length=4, max_length=4)


class Entry(Record):
    packId: Id
    version: Text
    grade: Literal["F1", "F2", "F3"]
    topic: Text
    genre: Text
    wordCount: int = Field(gt=0)
    purpose: Literal["practice", "baseline", "weekly", "weekly-2", "weekly-3", "weekly-4", "weekly-5", "endline"]
    pool: Literal["practice", "probe", "legacy-check"]
    reviewStatus: Literal["draft", "approved", "withdrawn", "legacy"]
    rightsSource: Text
    scope: Literal["school-pilot", "synthetic-only", "legacy-only"]
    blindReader: Text | None
    reviewer: Text | None
    reviewDate: Text | None
    title: Text
    sentences: list[Sentence] = Field(min_length=2)
    glosses: dict[Id, Gloss]
    questions: list[Question] = Field(min_length=1)


def read_entries():
    """Join independently stored pools to the release manifest by exact version."""
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    sources = {}
    for pool, items in (
        ("legacy", legacy_sources()),
        ("practice", json.loads((ROOT / "practice.json").read_text(encoding="utf-8"))),
        ("probe", json.loads((ROOT / "probes.json").read_text(encoding="utf-8"))),
    ):
        for version, body in items.items():
            if version in sources:
                raise ValueError(f"duplicate source {version}")
            if pool == "legacy":
                body = json.loads(json.dumps(body, default=sorted))
                source = "legacy-check" if version == "ferry.v1" else "practice"
            else:
                source = pool
            sources[version] = dict(body, pool=source)
    entries = []
    for metadata in manifest:
        version = metadata["version"]
        body = sources.pop(version, None)
        if not body or set(metadata) & set(body):
            raise ValueError(f"missing, repeated or conflicting content for {version}")
        entries.append({**metadata, **body})
    if sources:
        raise ValueError(f"unregistered versions: {sorted(sources)}")
    return entries


def _validate(entry):
    version = entry.version
    if not re.fullmatch(re.escape(entry.packId) + r"\.v[1-9][0-9]*", version):
        raise ValueError(f"{version}: invalid pack ID or version")
    if (entry.purpose == "practice") != (entry.pool == "practice"):
        raise ValueError(f"{version}: mismatched purpose and content pool")
    if entry.reviewStatus == "legacy" or (entry.reviewStatus == "withdrawn" and entry.scope == "legacy-only"):
        if version not in legacy_sources() or entry.scope != "legacy-only":
            raise ValueError(f"{version}: cannot inherit legacy access")
    elif entry.reviewStatus == "draft":
        if entry.scope != "synthetic-only":
            raise ValueError(f"{version}: draft scope")
    elif (entry.scope != "school-pilot" or not entry.blindReader or not entry.reviewer
          or entry.blindReader.casefold() == entry.reviewer.casefold() or not entry.reviewDate
          or date.fromisoformat(entry.reviewDate) > date.today()):
        raise ValueError(f"{version}: incomplete independent review")
    sentences = {s.id for s in entry.sentences}
    if len(sentences) != len(entry.sentences) or not sentences.issuperset(entry.glosses):
        raise ValueError(f"{version}: invalid sentence IDs")
    if sum(len(s.text.split()) for s in entry.sentences) != entry.wordCount:
        raise ValueError(f"{version}: incorrect word count")
    if len({q.id for q in entry.questions}) != len(entry.questions):
        raise ValueError(f"{version}: repeated question ID")
    if entry.pool != "legacy-check" and len(entry.questions) < 3:
        raise ValueError(f"{version}: at least three questions required")
    if entry.pool == "probe" and sorted(q.skillId for q in entry.questions) != sorted(SKILLS):
        raise ValueError(f"{version}: incomplete measurement skill set")
    for q in entry.questions:
        if not sentences.issuperset(q.evidence) or len(set(q.evidence)) != len(q.evidence):
            raise ValueError(f"{version}/{q.id}: invalid evidence")
        if any(len({getattr(h, lang) for h in q.hints}) < 4 for lang in ("en", "zh")):
            raise ValueError(f"{version}/{q.id}: repeated hint")
    if entry.pool == "practice" and not set(entry.glosses).difference(*(q.evidence for q in entry.questions)):
        raise ValueError(f"{version}: glossary identifies only answers")


def _normal(text):
    return " ".join(re.findall(r"\w+", unicodedata.normalize("NFKC", text).casefold()))


def _freeze(value):
    if isinstance(value, dict):
        return MappingProxyType({k: _freeze(v) for k, v in value.items()})
    if isinstance(value, list):
        return tuple(_freeze(v) for v in value)
    return value


def _copy(value):
    if isinstance(value, MappingProxyType):
        return {k: _copy(v) for k, v in value.items()}
    if isinstance(value, tuple):
        return [_copy(v) for v in value]
    return value


@dataclass(frozen=True)
class ReadingLesson:
    """JSON-compatible working copy for the original reader and assessment engine."""
    pack: str
    title: str
    sentences: list
    questions: list
    glosses: set
    has_check: bool = False


@dataclass(frozen=True)
class Pack:
    pack_id: str
    version: str
    title: str
    grade: str
    genre: str
    topic: str
    word_count: int
    purpose: str
    review_status: str
    pool: str
    sentences: tuple
    questions: tuple
    glosses: MappingProxyType
    has_check: bool = False

    @property
    def pack(self):
        return self.version

    @classmethod
    def from_entry(cls, entry):
        questions = [dict(q.model_dump(), evidence=frozenset(q.evidence)) for q in entry.questions]
        return cls(entry.packId, entry.version, entry.title, entry.grade, entry.genre, entry.topic,
                   entry.wordCount, entry.purpose, entry.reviewStatus, entry.pool,
                   _freeze([s.model_dump() for s in entry.sentences]), _freeze(questions),
                   _freeze({k: v.model_dump() for k, v in entry.glosses.items()}))

    def lesson(self):
        questions = [dict(_copy(q), evidence=set(q["evidence"])) for q in self.questions]
        return ReadingLesson(self.version, self.title, _copy(self.sentences), questions, set(self.glosses),
                             self.has_check)

    def public(self, preview=False):
        row = {"packId": self.pack_id, "version": self.version, "title": self.title, "grade": self.grade,
               "genre": self.genre, "topic": self.topic, "wordCount": self.word_count,
               "skills": list(dict.fromkeys(q["skillId"] for q in self.questions))}
        if preview:
            row.update(sentences=_copy(self.sentences), glosses=_copy(self.glosses))
        return row


def _coverage(rows):
    return {
        grade: {skill: sum(q["skillId"] == skill for pack in rows if pack.grade == grade for q in pack.questions)
                for skill in SKILLS}
        for grade in ("F1", "F2", "F3")
    }


class Catalog:
    def __init__(self, rows):
        packs, seen, purposes = {}, {}, {}
        for row in rows:
            entry = Entry.model_validate(row)
            _validate(entry)
            if entry.version in packs or purposes.setdefault(entry.packId, entry.purpose) != entry.purpose:
                raise ValueError(f"{entry.version}: duplicate version or changed purpose")
            # Revisions of one passage can reuse its IDs. Distinct packs cannot alias another
            # article, its questions, or a sentence from a reserved measurement form.
            keys = [("body", _normal(" ".join(s.text for s in entry.sentences)))]
            for q in entry.questions:
                keys.extend([("id", q.id), ("question", _normal(q.ask.en)), ("question", _normal(q.ask.zh))])
            for key in keys:
                if seen.setdefault(key, entry.packId) != entry.packId:
                    raise ValueError(f"{entry.version}: reused {key[0]}")
            for s in entry.sentences:
                owner = seen.setdefault(("sentence", _normal(s.text)), entry.purpose)
                if owner != entry.purpose:
                    raise ValueError(f"{entry.version}: exposed sentence from {owner}")
            packs[entry.version] = Pack.from_entry(entry)
        self.packs = MappingProxyType(packs)

        city = packs.get("reading-01.v1")
        if city and city.review_status in ("approved", "legacy") and self.ferry_available():
            packs[city.version] = replace(city, has_check=True)

    def ferry_available(self, *, synthetic=True):
        ferry = self.packs.get("ferry.v1")
        return bool(ferry and ferry.pool == "legacy-check" and
                    (ferry.review_status == "approved" or synthetic is True and ferry.review_status == "legacy"))

    def practice_versions(self):
        return tuple(p.version for p in self.packs.values()
                     if p.pool == "practice" and p.review_status in ("legacy", "approved"))

    def resolve_pack(self, pack_id, version=None):
        pack = self.packs[pack_id if version is None else version]
        if (version is not None and pack.pack_id != pack_id) or pack.pool != "practice" or pack.review_status == "draft":
            raise KeyError(pack_id)
        return pack

    def measurement_pack(self, purpose, *, synthetic=False):
        if purpose in PROBES:
            for state in (("approved", "draft") if synthetic is True else ("approved",)):
                for pack in self.packs.values():
                    if pack.pool == "probe" and pack.purpose == purpose and pack.review_status == state:
                        return pack.lesson()
        raise KeyError(purpose)

    def audit(self):
        # Count article IDs once. A signed revision can replace a held revision, never
        # inflate the number of distinct texts in a batch.
        practice = {}
        forms = {}
        for pack in self.packs.values():
            if pack.pool == "legacy-check":
                continue
            group, key = (practice, pack.pack_id) if pack.pool == "practice" else (forms, pack.purpose)
            if key not in group or pack.review_status == "approved":
                group[key] = pack
        batches = []
        for target in (2, 6, 12):
            rows = list(practice.values())[:target]
            approved = [p for p in rows if p.review_status == "approved"]
            held = {p.version: p.review_status for p in rows if p.review_status != "approved"}
            batches.append({"target": target, "candidates": len(rows), "approved": len(approved),
                            "questions": sum(len(p.questions) for p in rows), "held": held,
                            "coverage": _coverage(rows), "approvedCoverage": _coverage(approved)})
        status = {purpose: forms[purpose].review_status if purpose in forms else "absent" for purpose in PROBES}
        complete = batches[-1]["approved"] == 12 and all(value == "approved" for value in status.values())
        return {"batches": batches, "measurements": status, "crossPoolDuplicates": 0,
                "releaseReady": complete}

    def public_rows(self, grade="", topic="", genre="", length=""):
        rows = []
        for version in self.practice_versions():
            pack = self.packs[version]
            size = "short" if pack.word_count < 100 else "medium" if pack.word_count < 200 else "long"
            if all(not val or val == actual for val, actual in (
                    (grade, pack.grade), (topic, pack.topic), (genre, pack.genre), (length, size))):
                rows.append(pack.public())
        return rows


CATALOG = Catalog(read_entries())
measurement_pack = CATALOG.measurement_pack


def resolve_pack(pack_id, version=None):
    return CATALOG.resolve_pack(pack_id, version)


def practice_versions():
    return CATALOG.practice_versions()


def ferry_available(*, synthetic=True):
    return CATALOG.ferry_available(synthetic=synthetic)


def pilot_versions(pilot, db, learner):
    """Do not extend a school's content licence to an independent learner."""
    mode = pilot.settings.pilot_access_mode
    if mode != "legacy" and db.execute(
            "SELECT 1 FROM personal_learners WHERE user_id=?", (learner,)).fetchone():
        # A New City is available only in the local synthetic rehearsal.
        # The production catalogue currently has no individually licensed packs.
        return ("reading-01.v1",) if mode == "rehearsal" and "reading-01.v1" in practice_versions() else ()
    if not has_consent(db, learner, "reading", pilot.now_ms()):
        return ()
    versions = practice_versions()
    if mode == "rehearsal":
        return ("reading-01.v1",) if "reading-01.v1" in versions and is_synthetic(pilot, db, learner) else ()
    if mode == "legacy" and is_synthetic(pilot, db, learner):
        return versions
    approved = tuple(v for v in versions if CATALOG.packs[v].review_status == "approved")
    return approved[:1] if mode == "school" else approved


def _available_versions(request):
    pilot = getattr(request.app.state, "pilot", None)
    if pilot is None:
        return practice_versions()
    with pilot.transaction() as db:
        actor = principal_for(request, db)
        if "student" in actor.roles:
            return pilot_versions(pilot, db, actor.user_id)
        # A teacher may choose an individual from a mixed class. The assignment
        # transaction rechecks every intended recipient against their own scope.
        related = is_teacher if "teacher" in actor.roles else is_guardian
        available = set()
        for row in db.execute("""SELECT id FROM users WHERE school_id=? AND role='student' AND active=1
                AND NOT EXISTS(SELECT 1 FROM erasure_ledger WHERE learner_id=users.id)""", (actor.school_id,)):
            if related(db, actor.user_id, row["id"], pilot.now_ms()):
                available.update(pilot_versions(pilot, db, row["id"]))
        return available


def pack_router():
    router = APIRouter(prefix="/api/packs")

    @router.get("")
    async def list_packs(request: Request, grade: str = "", topic: str = "", genre: str = "", length: str = ""):
        versions = _available_versions(request)
        return [row for row in CATALOG.public_rows(grade, topic, genre, length) if row["version"] in versions]

    @router.get("/{pack_id}/{version}")
    async def preview(request: Request, pack_id: str, version: str):
        if version not in _available_versions(request) or CATALOG.packs[version].pack_id != pack_id:
            raise HTTPException(404)
        return resolve_pack(pack_id, version).public(preview=True)

    return router

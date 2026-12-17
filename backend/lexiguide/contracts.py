"""Camel-case JSON contracts, including both existing on-disk schema versions.

State remains JSON data rather than framework objects so a Python deployment can
read the original Node session files without a migration or implicit coercion.
"""
from __future__ import annotations

from datetime import datetime, timezone
import math
import re
from typing import Any, Literal, NotRequired, TypedDict


TaskType = Literal["reading", "writing", "vocabulary", "speaking"]
Difficulty = Literal["standard", "harder", "simpler"]
Assessment = Literal["correct", "incorrect", "unclear"]
MessageSource = Literal["model", "repaired", "fallback"]
SessionPhase = Literal["chat", "reflection", "done"]
SessionState = dict[str, Any]
SessionSnapshot = dict[str, Any]
CreateSessionInput = dict[str, Any]
SessionRecord = dict[str, Any]
MATERIAL_TASK_ID = "material-reading"
UUID_PATTERN = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$", re.I)
SEGMENT_ID_PATTERN = re.compile(r"^[a-zA-Z0-9_-]{1,80}$")


class MaterialSessionSource(TypedDict):
    kind: Literal["material"]
    materialId: str
    revision: int
    pageNumber: int
    segmentIds: list[str]
    instructionSegmentId: NotRequired[str]


class MaterialCitation(TypedDict):
    materialId: str
    revision: int
    pageNumber: int
    segmentId: str
    order: int


class MaterialPassage(TypedDict):
    citation: MaterialCitation
    text: str


class MaterialEvidence(TypedDict):
    source: MaterialSessionSource
    passages: list[MaterialPassage]
    instruction: NotRequired[MaterialPassage]


def is_uuid(value: Any) -> bool:
    return isinstance(value, str) and UUID_PATTERN.fullmatch(value) is not None


def is_integer(value: Any, minimum: int | None = None, maximum: int | None = None) -> bool:
    return (type(value) is int and (minimum is None or value >= minimum)
            and (maximum is None or value <= maximum))


def parse_time(value: str) -> datetime:
    if not isinstance(value, str) or not value:
        raise ValueError("时间必须是 ISO 日期字符串")
    try:
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (ValueError, TypeError) as error:
        raise ValueError("时间必须是 ISO 日期字符串") from error
    # Node's ISO timestamps include an offset. Old date-only records are UTC.
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def iso_time(value: str | datetime | int | float) -> str:
    if isinstance(value, str):
        parsed = parse_time(value)
    elif isinstance(value, datetime):
        parsed = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value
    elif isinstance(value, (int, float)) and not isinstance(value, bool):
        parsed = datetime.fromtimestamp(value / 1000, tz=timezone.utc)
    else:
        raise ValueError("时间值必须是日期、ISO 字符串或毫秒时间戳")
    return parsed.astimezone(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def _is_time(value: Any) -> bool:
    try:
        parse_time(value)
        return True
    except (ValueError, TypeError, OverflowError):
        return False


def is_material_session_source(value: Any) -> bool:
    if not isinstance(value, dict):
        return False
    if set(value) - {"kind", "materialId", "revision", "pageNumber", "segmentIds", "instructionSegmentId"}:
        return False
    segments = value.get("segmentIds")
    instruction = value.get("instructionSegmentId")
    return (value.get("kind") == "material" and is_uuid(value.get("materialId"))
            and is_integer(value.get("revision"), 1, 9007199254740991)
            and is_integer(value.get("pageNumber"), 1, 10)
            and isinstance(segments, list) and 1 <= len(segments) <= 3
            and all(isinstance(segment, str) and SEGMENT_ID_PATTERN.fullmatch(segment) for segment in segments)
            and len(set(segments)) == len(segments)
            and ("instructionSegmentId" not in value or (isinstance(instruction, str)
                 and SEGMENT_ID_PATTERN.fullmatch(instruction) is not None and instruction not in segments)))


def material_citations(evidence: MaterialEvidence | None) -> list[MaterialCitation] | None:
    if evidence is None:
        return None
    from copy import deepcopy
    citations = [passage["citation"] for passage in evidence["passages"]]
    if evidence.get("instruction"):
        citations.append(evidence["instruction"]["citation"])
    return deepcopy(citations)


def _valid_citations(turn: dict[str, Any], source: dict[str, Any] | None) -> bool:
    if source is None:
        return "citations" not in turn
    citations = turn.get("citations")
    segments = source["segmentIds"] + ([source["instructionSegmentId"]] if "instructionSegmentId" in source else [])
    return (isinstance(citations, list) and len(citations) == len(segments)
            and all(isinstance(citation, dict) and citation.get("segmentId") == segment
                    and citation.get("materialId") == source["materialId"]
                    and citation.get("revision") == source["revision"]
                    and citation.get("pageNumber") == source["pageNumber"]
                    and is_integer(citation.get("order"), 1, 9007199254740991)
                    for citation, segment in zip(citations, segments)))


def validate_session_state(value: Any) -> None:
    required = {"schemaVersion", "sessionId", "version", "creationRequestId", "creationPayloadHash", "studentRef", "phase", "goal", "taskId", "confidenceBefore", "confidenceAfter", "difficulty", "streak", "turns", "guardLog", "reflections", "receipts", "record", "chatStartedAt", "chatEndedAt", "timeCapMinutes", "maxTurns", "lastUpdatedAt"}
    if not isinstance(value, dict) or not required <= value.keys():
        raise ValueError("会话文件格式无效或 schemaVersion 不受支持")
    goal = value["goal"]
    if (not is_integer(value["schemaVersion"], 1, 2) or not is_uuid(value["sessionId"])
            or not is_uuid(value["creationRequestId"]) or not is_integer(value["version"], 1)
            or not isinstance(value["creationPayloadHash"], str)
            or not (value["studentRef"] is None or isinstance(value["studentRef"], str))
            or value["phase"] not in ("chat", "reflection", "done")
            or not isinstance(goal, dict) or goal.get("type") not in ("reading", "writing", "vocabulary", "speaking") or not isinstance(goal.get("text"), str)
            or not isinstance(value["taskId"], str) or not is_integer(value["confidenceBefore"], 1, 5)
            or not (value["confidenceAfter"] is None or is_integer(value["confidenceAfter"], 1, 5))
            or value["difficulty"] not in ("standard", "harder", "simpler") or not is_integer(value["streak"])
            or not is_integer(value["maxTurns"], 1)
            or type(value["timeCapMinutes"]) not in (int, float) or not math.isfinite(value["timeCapMinutes"]) or value["timeCapMinutes"] <= 0
            or not _is_time(value["lastUpdatedAt"])
            or not (value["chatStartedAt"] is None or _is_time(value["chatStartedAt"]))
            or not (value["chatEndedAt"] is None or _is_time(value["chatEndedAt"]))
            or any(not isinstance(value[field], list) for field in ("turns", "guardLog", "reflections", "receipts"))):
        raise ValueError("会话文件格式无效或 schemaVersion 不受支持")
    source = value.get("learningSource")
    if value["schemaVersion"] == 2:
        if (not is_material_session_source(source) or not is_uuid(value.get("materialOwnerId"))
                or value["taskId"] != MATERIAL_TASK_ID or goal["type"] != "reading"):
            raise ValueError("会话材料来源格式无效")
    elif "learningSource" in value or "materialOwnerId" in value or value["taskId"] == MATERIAL_TASK_ID:
        raise ValueError("会话材料来源格式无效")
    for turn in value["turns"]:
        if (not isinstance(turn, dict) or not isinstance(turn.get("id"), str) or turn.get("role") not in ("ai", "student")
                or not isinstance(turn.get("content"), str) or not _is_time(turn.get("at"))
                or not _valid_citations(turn, source if turn["role"] == "ai" else None)
                or ("assessment" in turn and turn["assessment"] not in ("correct", "incorrect", "unclear"))
                or ("source" in turn and turn["source"] not in ("model", "repaired", "fallback"))):
            raise ValueError("会话文件中的轮次无效")
    reflections = value["reflections"]
    if len(reflections) > 3 or any(not isinstance(item, dict) or not is_integer(item.get("questionIndex"), index, index)
                                   or not isinstance(item.get("question"), str) or not isinstance(item.get("answer"), str)
                                   for index, item in enumerate(reflections)):
        raise ValueError("会话文件中的反思无效")
    receipts = value["receipts"]
    if any(not isinstance(item, dict) or not is_uuid(item.get("requestId"))
           or not isinstance(item.get("operation"), str) or not isinstance(item.get("payloadHash"), str)
           or not is_integer(item.get("committedVersion"), 1, value["version"]) or not _is_time(item.get("at")) for item in receipts):
        raise ValueError("会话文件中的回执无效")
    if len({item["requestId"] for item in receipts}) != len(receipts):
        raise ValueError("会话文件中的回执重复")
    record = value["record"]
    if record is not None:
        if (not isinstance(record, dict) or value["phase"] != "done" or record.get("sessionId") != value["sessionId"]
                or record.get("studentId") != (value["studentRef"] if value["studentRef"] is not None else value["sessionId"])
                or record.get("completed") is not True or not is_integer(record.get("duration"), 1)
                or record.get("goalType") != goal["type"] or record.get("goalText") != goal["text"]
                or record.get("confidenceBefore") != value["confidenceBefore"] or record.get("confidenceAfter") != value["confidenceAfter"]
                or record.get("difficulty") != value["difficulty"] or not _is_time(record.get("date"))):
            raise ValueError("会话文件中的完成记录无效")
    if value["phase"] == "done" and (record is None or len(reflections) != 3 or value["confidenceAfter"] is None):
        raise ValueError("会话文件中的完成记录无效")

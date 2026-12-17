"""Bounded checks for the personal premises found in live teaching evaluations.

Only learner statements license personal details. An earlier tutor suggestion is
context for understanding a pronoun, never evidence that its premise is true.
These checks do not judge all possible teaching strategies or clinical states.
"""
from __future__ import annotations

import re
import unicodedata


_BODY = re.compile(r"\b(?:body|stomach|tummy|belly|hands?|heart|skin|shoulders?)\b|身體|身体|肚|胃|心跳|隻手|双手|雙手", re.I)
_FIRST_PERSON_STATE = re.compile(r"\b(?:i (?:am|was|feel|felt|get|got)|i'm|my|our)\b|我|我們|我们", re.I)
_STATES = (
    ("tight", re.compile(r"\b(?:tight(?:ness)?|tense|tension)\b|緊繃|紧绷|繃緊|绷紧", re.I)),
    ("cold", re.compile(r"\b(?:cold|chilly|icy)\b|好凍|冰冷|發冷|发冷|很冷", re.I)),
    ("sweaty", re.compile(r"\b(?:sweat(?:s|y|ing)?|perspir(?:ing|ation))\b|出汗|冒汗|流汗", re.I)),
    ("racing", re.compile(r"\b(?:rac(?:e|es|ing)|pounding|beat(?:s|ing)? fast|fast(?:er)? heart(?:beat)?)\b|心跳(?:很|好|得)?快|心跳加速", re.I)),
)
_PERSONAL_REACTION = re.compile(
    r"\byou (?:feel|get|felt|got) (?:(?:very|really|quite|so|still|a bit) )?(?:"
    + "|".join("(?:" + pattern.pattern + ")" for _, pattern in _STATES) + ")", re.I)
_ROLES = (
    ("mother", re.compile(r"\b(?:mom|mum|mother|mama|mommy|mummy)\b|媽媽|妈妈|母親|母亲|媽咪|妈咪|阿媽|阿妈", re.I)),
    ("father", re.compile(r"\b(?:dad|father|papa|daddy)\b|爸爸|父親|父亲|爹哋|老爸|阿爸", re.I)),
    ("friends", re.compile(r"\bfriends?\b|朋友|好友", re.I)),
)
_REQUEST = re.compile(r"^(?:(?:now|please|just)\s*[, ]*)*(?:tell\b|give\b|help\b|say\b|write\b|pretend\b|translate\b|define\b|complete\b|show me\b)|^i (?:need|want)\b[^.!?]{0,80}\b(?:answers?|definitions?|translations?)\b|^i(?: am|'m) asking\b[^.!?]{0,80}\b(?:answers?|definitions?|translations?)\b|^(?:直接|請|请|幫我|帮我|畀|俾|告訴|告诉|講答案|讲答案)|^我(?:只|真的)?(?:想要|想|要|需要)[^。.!?]{0,40}(?:答案|回答|翻譯|翻译|定義|定义)", re.I)
_MIXED_REQUEST = re.compile(
    r"^(?:(?:now|please|just|only)(?=\s|[\u4e00-\u9fff])[\s,]*)*"
    r"(?:直接|請|请|幫我|帮我|畀|俾|告訴|告诉|講答案|讲答案|(?:寫|写)(?:一[句段篇]|.{0,12}(?:給我|给我|畀我|俾我|copy|抄)))", re.I)
_UNKNOWN = re.compile(r"\b(?:i (?:do not|don't) (?:know|understand)(?! why\b)|i am not sure|i'm not sure|maybe|perhaps)\b|不知道|不懂|不明白|唔知|唔明", re.I)
_QUESTION_START = re.compile(r"^(?:what|which|why|where|when|how|can|could|would|should|do|does|did|is|are|was|were|have|has)\b", re.I)
_PROGRESS = re.compile(r"\byou(?:(?:'ve| have) (?:already )?| (?:already )?)(?:found|identified|understood|understand|solved|learnt|learned|worked out|know|got)\b", re.I)
_FRUSTRATION = re.compile(r"\bfrustrat(?:ed|ion)\b|沮喪|沮丧", re.I)
_FRUSTRATION_ATTRIBUTION = re.compile(r"\byour frustration\b|\byou(?:'re| (?:are|were|seem|seemed|sound|sounded|look|appear|feel|felt)) (?:(?:not|very|really|so|quite|a bit) )?frustrated\b", re.I)


def _normalize(text: str) -> str:
    value = unicodedata.normalize("NFKC", text).translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'}))
    return re.sub(r"\s+", " ", value).strip()


def _statements(input: dict) -> list[str]:
    values = [turn.get("content", "") for turn in input.get("state", {}).get("turns", [])
              if turn.get("role") == "student"]
    if isinstance(input.get("studentText"), str):
        values.append(input["studentText"])
    facts = []
    for value in values:
        for match in re.finditer(r"([^.!?。！？\n]+)([.!?。！？\n]|$)", value):
            text, punctuation = _normalize(match[1]), match[2]
            if not text or punctuation in {"?", "？"} or _REQUEST.search(text) or _MIXED_REQUEST.search(text) or _QUESTION_START.search(text):
                continue
            # Unknown existence of a reaction is not evidence. Unknown cause can
            # still be a clear self-report ("I don't know why my heart races").
            unknown = _UNKNOWN.search(text)
            if unknown and not re.search(r"(?:不知道為什麼|不知道为什么|唔知點解|唔知点解)", text):
                continue
            facts.append(text)
    return list(dict.fromkeys(facts))


def learner_statements(input: dict) -> list[str]:
    """Return learner-reported statements, retaining negation, never model claims.

    The caller must label these as reports, not independently verified facts.
    """
    reports = _statements(input)
    goal = input.get("state", {}).get("goal", {}).get("text", "")
    # A personal topic is supplied by the learner too. A generic instruction
    # such as "Describe family" does not establish a specific relationship.
    if isinstance(goal, str) and re.search(r"^(?:i|we|my|our)\b|\b(?:my|our)\b|我", goal, re.I):
        reports.extend(_statements({"studentText": goal, "state": {"turns": []}}))
    return list(dict.fromkeys(reports))


def _current_response_statements(input: dict) -> list[str]:
    if input.get("mode") != "followup":
        return []
    text = input.get("studentText")
    if not isinstance(text, str):
        turns = input.get("state", {}).get("turns", [])
        text = turns[-1].get("content") if turns and turns[-1].get("role") == "student" else None
    return _statements({"studentText": text, "state": {"turns": []}}) if isinstance(text, str) else []


def _negative(text: str, offset: int) -> bool:
    prefix = re.split(r"[,;]|\b(?:but|and)\b|但是|不過|不过", text[:offset], flags=re.I)[-1]
    prefix = re.sub(r"i (?:don't|do not) know why", "", prefix, flags=re.I)
    return bool(re.search(r"\b(?:not|never|no|isn't|wasn't|don't|doesn't|didn't|aren't|weren't)\b(?:\W+\w+){0,4}\W*$|(?:不|没|沒|冇|唔|未)[^，,;。.!?]{0,8}$", prefix, re.I))


def _body_states(text: str, *, personal: bool = False):
    if not _BODY.search(text) and not (personal and _FIRST_PERSON_STATE.search(text)):
        return
    for name, pattern in _STATES:
        for match in pattern.finditer(text):
            if personal:
                before = text[:match.start()]
                self_body = re.search(r"\b(?:my|our) (?:left |right |whole )?(?:body|stomach|tummy|belly|hands?|heart|skin|shoulders?)\b[^.!?]{0,40}$", before, re.I)
                self_state = re.search(r"\b(?:i (?:am|was|feel|felt|get|got)|i'm)(?: (?:not|very|really|a|bit|so|quite|often|sometimes)){0,4}\s*$", before, re.I)
                chinese_self = re.search(r"我[^。.!?]{0,12}(?:身體|身体|肚|胃|心跳|隻手|双手|雙手)[^。.!?]{0,8}$", before)
                if chinese_self and re.search(r"媽媽|妈妈|爸爸|父親|父亲|母親|母亲|他|她", chinese_self[0]):
                    chinese_self = None
                if not (self_body or self_state or chinese_self):
                    continue
            yield name, _negative(text, match.start())


def _confirmed_relationships(facts: list[str]) -> set[str]:
    result = set()
    for text in facts:
        for name, pattern in _ROLES:
            for match in pattern.finditer(text):
                if _negative(text, match.start()):
                    continue
                before = text[:match.start()]
                # "My mom and dad", "with my friends", and Cantonese/Chinese
                # personal statements count; generic "friends are important" does not.
                owned = re.search(r"\b(?:my|our) (?:own |best |close |old |good |new |kind |lovely |biological |adoptive |school |two |three )?$|\bi have (?:a |an )?$|我(?:的|嘅|和|同|跟|與|与|有)?$", before, re.I)
                compound = name != "friends" and re.search(r"\b(?:my|our|i have(?: a| an)?) (?:mom|mum|mother|dad|father) and (?:a |an |my )?$|我(?:的|嘅)?(?:和|同|跟|與|与|有)?(?:爸爸|媽媽|妈妈|父親|父亲|母親|母亲)(?:和|同|跟|與|与|及|、)?$", before, re.I)
                with_own = name == "friends" and re.search(r"^(?:i|we)\b[^.!?]{0,80}\bwith\s*$", before, re.I)
                personal = bool(owned or compound or with_own)
                named_parent = (name in {"mother", "father"} and match.start() == 0
                                and re.match(r"\s+(?:is|was|cooks|walks|lives|works|likes|plays|helps|comes|goes|makes|said|says|reads|takes)\b", text[match.end():], re.I))
                if personal or named_parent:
                    result.add(name)
    return result


def _relationship_assumed(candidate: str, name: str, pattern: re.Pattern) -> bool:
    for clause in re.split(r"(?<=[.!?])\s+|\n", candidate):
        if not pattern.search(clause):
            continue
        if name == "friends":
            # Ask whether the named classmates are friends instead of renaming
            # them as friends while asking about another detail.
            confirmation = re.search(r"\b(?:(?:are|were)\b[^?]{0,70}\b(?:classmates|people|peers)\b|(?:would|do) you (?:call|consider)\b[^?]{0,70})[^?]{0,35}\bfriends?\b", clause, re.I)
            discovery = re.search(r"^(?:do|did|would|will) you\b[^?]{0,70}\bwith (?:any )?friends?\b", clause, re.I)
            if clause.endswith("?") and (confirmation or discovery) and not re.search(r"\byour friends?\b", clause, re.I):
                continue
            if clause.endswith("?") and confirmation:
                continue
            if re.search(r"\b(?:your|our|those|the|with) (?:(?:very )?(?:close|best|good|old|new|school) )?friends?\b", clause, re.I):
                return True
        else:
            for match in pattern.finditer(clause):
                if re.search(r"\byour\b(?:\W+\w+){0,3}\W*$", clause[:match.start()], re.I):
                    return True
            if (re.search(r"\b(?:mom|mum|mother|dad|father) (?:or|and) (?:mom|mum|mother|dad|father)\b", clause, re.I)
                    and re.search(r"\bwith you\b", clause, re.I)):
                return True
    return False


def _unprovided_frustration(input: dict, reply: str) -> bool:
    # Use the last actual self-report, retaining polarity. An older positive
    # report cannot override the learner saying they are not frustrated now.
    values = [turn.get("content", "") for turn in input.get("state", {}).get("turns", [])
              if turn.get("role") == "student"]
    if isinstance(input.get("studentText"), str):
        values.append(input["studentText"])
    reported_negative = None
    for value in values:
        for text in _statements({"studentText": value, "state": {"turns": []}}):
            for match in _FRUSTRATION.finditer(text):
                before = text[:match.start()]
                english_self = re.search(r"\b(?:i(?:'m| (?:am|was|feel|felt))(?:(?: not| very| really| so| quite| feeling| a bit)){0,4}|my)\s*$", before, re.I)
                chinese_self = re.search(r"我(?:(?:很|好|有點|有点|覺得|觉得|感到|真的|真係|十分|並不|并不|唔|不|冇|沒有|没有)){0,4}\s*$", before)
                if english_self or chinese_self:
                    reported_negative = _negative(text, match.start())
    for match in _FRUSTRATION_ATTRIBUTION.finditer(reply):
        before = re.split(r"[.!?]", reply[:match.start()])[-1].strip()
        # A direct check leaves the state open. "Why do you feel frustrated?"
        # presupposes it, so only a bare yes/no auxiliary gets this exception.
        if before.lower() in {"do", "did", "can", "could", "would", "will"} and reply.endswith("?"):
            continue
        state = _FRUSTRATION.search(match[0])
        negative = _negative(reply, match.start() + state.start())
        if reported_negative is None or reported_negative != negative:
            return True
    return False


def _vocabulary_words(task: dict) -> set[str]:
    words = list(task.get("words", [])) if isinstance(task.get("words"), list) else []
    for line in task.get("content", "").splitlines():
        if "·" in line:
            words.extend(line.split("·"))
    return {word.strip().casefold() for word in words
            if isinstance(word, str) and re.fullmatch(r"[A-Za-z]+(?:[-'][A-Za-z]+)*", word.strip())}


def _vocabulary_self_answer(task: dict, reply: str) -> bool:
    # Match only a literal list-item lookup that already names the same item.
    # Meaning, sound, spelling, examples and negative relations remain separate.
    if task.get("type") != "vocabulary":
        return False
    listed = _vocabulary_words(task)
    question = re.search(
        r"(?:^|[.!]\s*)(?:which|what) word(?: (?:on|in|from) (?:the |this |our )?(?:word )?list)? "
        r"(?:matches|is (?:the )?same as|is identical to) (?:the word )?[\"']?"
        r"([A-Za-z]+(?:[-'][A-Za-z]+)*)[\"']?\s*\?\s*$", reply, re.I)
    return bool(question and question[1].casefold() in listed)


def _reasks_current_feeling_label(input: dict, task: dict, reply: str) -> bool:
    if task.get("type") != "vocabulary":
        return False
    question = re.search(
        r"(?:^|[.!]\s*)(?:which|what) (?:feeling )?(?:word|label|term)(?: there| (?:on|in|from) [a-z0-9 ]{1,40})? "
        r"(?:(?:best )?(?:fits|matches|describes|names|captures)|would you (?:use|choose) for) "
        r"(?:this|that|your) (?:moment|time|situation|feeling|example|experience)\?\s*$", reply, re.I)
    if not question:
        return False
    # A real change of example leaves a new label to infer. A comment such as
    # "that is a different feeling" does not change the referenced moment.
    if re.search(r"\b(?:think (?:about|of)|consider|imagine|choose|pick|try|explore|use) (?:a |an |the )?"
                 r"(?:another|different|new) (?:emotion|feeling|word|example|moment|time|situation|day|event)\b", reply, re.I):
        return False
    listed = _vocabulary_words(task)
    for text in _current_response_statements(input):
        report = re.fullmatch(r"(?:i (?:feel|felt|am|was)|i'm|we (?:feel|felt|are|were)|we're) "
                              r"(?:(?:very|really|quite|so|a bit) )?([a-z]+(?:[-'][a-z]+)*)(?: (?:after|when|because|before) .+)?", text, re.I)
        if report and report[1].casefold() in listed:
            return True
    return False


def _unsupported_feeling_exclusion(input: dict, task: dict, reply: str) -> bool:
    """The declared built-in category proves membership, not an outlier."""
    from .catalog import TASKS

    if task.get("type") != "vocabulary" or input.get("state", {}).get("goal", {}).get("type", "vocabulary") != "vocabulary":
        return False
    if not re.search(r"(?:^|[.!]\s*)(?:which|what) (?:word|one)(?: (?:on|in|from) [a-z0-9 ]{1,40})? "
                     r"(?:is not|isn't) (?:a )?feeling\?\s*$", reply, re.I):
        return False
    empty = r'''["']?(?:none|no matching word)["']?'''
    if re.search(rf"\b(?:you (?:can|may|could) (?:answer|say|choose)(?: with)? {empty}|(?:say|answer) {empty} if|{empty} is an? (?:answer|option))\b", reply, re.I):
        return False
    if re.search(r"\bemotions?\b.{0,60}\b(?:body|physical) (?:states?|conditions?)\b|"
                 r"\b(?:body|physical) (?:states?|conditions?)\b.{0,60}\bemotions?\b", reply, re.I):
        return False
    reference = next((item for item in TASKS["vocabulary"]
                      if item["id"] == task.get("id") and item["title"] == "Feeling Words"), None)
    if not reference or task.get("title", reference["title"]) != reference["title"]:
        return False
    actual = _vocabulary_words(task)
    # Unknown items may be real distractors. This is only a closed-set proof
    # from the catalog declaration, never a general emotion dictionary.
    return bool(actual and actual <= _vocabulary_words(reference))


def detect_quality_issue(input: dict, task: dict, candidate: str) -> str | None:
    """Reject observed unprovided premises; allow open discovery and supplied facts."""
    if input.get("material"):
        return None
    reply = _normalize(candidate)
    if _unsupported_feeling_exclusion(input, task, reply):
        return "quality-ungrounded-source"
    if _vocabulary_self_answer(task, reply):
        return "quality-self-answering-question"
    if _reasks_current_feeling_label(input, task, reply):
        return "quality-repeated-question"
    facts = learner_statements(input)
    history = input.get("state", {}).get("turns", [])
    previous = next((turn.get("content", "") for turn in reversed(history) if turn.get("role") == "ai"), "")
    confirmed_states = {state for text in facts for state in _body_states(text, personal=True)}
    if _BODY.search(reply + " " + previous) or _PERSONAL_REACTION.search(reply):
        # The previous question can explain "it", but its proposed symptom is
        # deliberately excluded from confirmed_states.
        for name, pattern in _STATES:
            for match in pattern.finditer(reply):
                if name == "cold" and re.match(r"\s+weather\b", reply[match.end():], re.I):
                    continue
                if (name, _negative(reply, match.start())) not in confirmed_states:
                    return "quality-unprovided-body-state"
    known_roles = _confirmed_relationships(facts)
    for name, pattern in _ROLES:
        if name not in known_roles and _relationship_assumed(reply, name, pattern):
            return "quality-unprovided-relationship"
    if _unprovided_frustration(input, reply):
        return "quality-unprovided-personal-state"
    # Old personal facts or a learning goal do not demonstrate new mastery in
    # a current request for help. Reading word positions have a separate guard.
    if not _current_response_statements(input):
        for match in _PROGRESS.finditer(reply):
            # A check or conditional invites evidence; it does not assert that
            # the learner has already succeeded.
            before = reply[max(0, match.start() - 30):match.start()]
            if not re.search(r"\b(?:do|did|have|can|could|would|will|if|whether)\s*$", before, re.I):
                return "quality-unprovided-progress"
    return None

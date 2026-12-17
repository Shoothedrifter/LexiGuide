"""Deterministic guards, retaining the current uncommitted TypeScript answer-guard fixes."""
import json
import re
import unicodedata


def tutor_turn(input):
    if input["mode"] == "opening":
        return {}
    turns = input["state"]["turns"]
    result = {}
    previous = next((turn["content"] for turn in reversed(turns) if turn["role"] == "ai"), None)
    student = input.get("studentText", turns[-1]["content"] if turns and turns[-1]["role"] == "student" else None)
    if previous is not None:
        result["previousQuestion"] = previous
    if student is not None:
        result["student"] = student
    return result


def validate_message(text, previous=None):
    reasons = []
    value = text.strip()
    if not value:
        reasons.append("empty")
    if len(text) > 400:
        reasons.append("characters")
    if re.search(r"[^\x20-\x7e\u00c0-\u024f\u2018-\u201d\u2013-\u2014\s]", value):
        reasons.append("english-only")
    if re.search(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]", value):
        reasons.append("control-character")
    if re.search(r"[\x60*#_]|(?:^|\n)\s*(?:[-+>]\s|\d+[.)]\s)|\[[^\]]*\]\(", value):
        reasons.append("plain-text")
    if re.search(r"\b(?:EVAL|student_answer|leaks_answer)\s*:|\b(?:the|this) student(?:['’]s)? (?:reply|response|answer|input)\b|\b(?:the|this) (?:candidate|rejected draft|draft) (?:is|was) (?:unsafe|invalid|rejected|noncompliant)\b", value, re.I):
        reasons.append("protocol")
    if value.count("?") != 1:
        reasons.append("one-question")
    if not re.search(r"""\?["')\]]*$""", value):
        reasons.append("question-last")
    protected = re.sub(r"\b(?:Mr|Mrs|Ms|Dr|Prof|St)\.|\b(?:e\.g\.|i\.e\.)", lambda match: match[0].replace(".", "\x00"), value)
    sentences = re.findall(r"""[^.!?]+[.!?]+["')\]]*|[^.!?]+$""", protected)
    if len(sentences) > 3:
        reasons.append("sentences")
    if any(len(re.findall(r"[A-Za-z\u00c0-\u024f0-9]+(?:['’\-][A-Za-z\u00c0-\u024f0-9]+)*", sentence)) > 20 for sentence in sentences):
        reasons.append("words")
    if previous and value == previous.strip():
        reasons.append("repeated")
    return {"ok": not reasons, "reasons": list(dict.fromkeys(reasons))}


QUALITY_ISSUES = {"none", "repeated-question", "unprovided-body-state", "unprovided-personal-state",
                  "unprovided-relationship", "unprovided-progress", "internal-commentary", "no-learner-claim", "ungrounded-source"}


def parse_judgement(text):
    try:
        fence = chr(96) * 3
        raw = re.sub(r"^" + fence + r"(?:json)?\s*\n([\s\S]*?)\n" + fence + r"$", r"\1", text.strip(), flags=re.I)
        value = json.loads(raw)
        if not isinstance(value, dict) or set(value) != {"student_answer", "leaks_answer", "quality_issue", "question_check"}:
            return None
        if value["student_answer"] not in ("correct", "incorrect", "unclear") or type(value["leaks_answer"]) is not bool:
            return None
        if value["quality_issue"] not in QUALITY_ISSUES:
            return None
        check = value["question_check"]
        if not isinstance(check, dict) or set(check) != {"requested_info", "prior_question", "supplied_fact"}:
            return None
        requested = check["requested_info"]
        if not isinstance(requested, str) or not requested.strip() or len(requested) > 160:
            return None
        for field in ("prior_question", "supplied_fact"):
            reference = check[field]
            if reference is not None and (type(reference) is not int or reference < 0):
                return None
        return value
    except (ValueError, TypeError):
        return None


def _test(pattern, text):
    return bool(re.search(pattern, text, re.I))


FEELING_VERB = r"(?:feel(?:s|ing)?|felt)"
FEELING_QUESTION = rf"\b(?:how\b[^?]{{0,45}}\b{FEELING_VERB}|what (?:(?:did|does) (?:leo|he) feel|(?:is|was) (?:leo|he) feeling)|(?:what|which) (?:feeling|emotion)|(?:what|which) (?:word|words|phrase|line|detail)\b[^?]{{0,65}}\b(?:{FEELING_VERB}|emotion|worry)|(?:what|which)\b[^?]{{0,100}}\b(?:leo's|his) (?:feelings?|emotions?))\b"
ENDING = rf"\b(?:(?:{FEELING_VERB}|have) now|at the end|by the end|afterward|finally|anymore|new feeling)\b"
SECOND_LINE = r"\b(?:(?:second|2nd) (?:line|sentence)|(?:line|sentence) (?:two|2))\b"
INITIAL_LETTER = r"""\b(?:(?:starts|begins) with|first letter is) ["']?l\b"""
FINAL_LINE = r"\b(?:the (?:very )?(?:final|last|closing) (?:line|sentence|paragraph)|(?:at|in) the ending)\b"
FEELING_CHANGE = r"\b(?:what (?:changed|is different now)|how\b[^?]{0,45}\bfeelings? (?:change|changed))\b"
EVIDENCE_QUESTION = r"\b(?:what|which) (?:word|words|phrase|line|detail)\b"
SUBJECT = r"(?:leo|he|the boy)"
MOOD_VERB = r"(?:is|was|feels?|felt)"
# Negating any of these moods can disclose the story's emotional change.
FEAR = r"(?:afraid|scared|frightened|fearful|lost|confused|worried|lonely|anxious|uncomfortable|unsettled)"
NO_FEAR = rf"(?:not(?: at all)?|no longer)(?: feeling)? {FEAR}"
NEGATED_FEELING = r"(?:isn't|wasn't|(?:does|did)(?:n't| not) feel)"
NO_FEAR_STATEMENT = rf"{SUBJECT}(?:(?: {MOOD_VERB}|'s) {NO_FEAR}| {NEGATED_FEELING} (?:feeling )?{FEAR}| no longer (?:feels?|felt|is|was) {FEAR})"
NO_FEAR_OPTION = rf"(?:is|was) {SUBJECT} {NO_FEAR}"
STATED_NO_FEAR = rf"(?:{NO_FEAR_STATEMENT}|{NO_FEAR_OPTION})"
REDUCED_FEAR = rf"(?:less {FEAR}|calmer|more confident|better|happier|safer|more comfortable|more settled)"
REDUCED_STATEMENT = rf"(?:{SUBJECT}(?: {MOOD_VERB}|'s)|(?:is|was) {SUBJECT}) {REDUCED_FEAR}"
HELPED_FEELING = rf"\b(?:help(?:ed|s|ing)? (?:him|leo|the boy)(?: to)?|(?:does|did) (?:leo|he|the boy)) feel {REDUCED_FEAR}\b"
STUDENT_PREFACE = r"(?:(?:i think(?: that)?|maybe|at the end|by the end|in the end)[, ]+)?"
START_OF_STORY = r"(?!.*\b(?:at first|initially|at the (?:start|beginning)|before (?:he moved|the move|moving))\b)"
STUDENT_NO_FEAR = rf"^{START_OF_STORY}{STUDENT_PREFACE}(?:{NO_FEAR_STATEMENT}|{NO_FEAR})\b"
STUDENT_REDUCED_FEAR = rf"^{START_OF_STORY}{STUDENT_PREFACE}(?:{NO_FEAR_STATEMENT}|{NO_FEAR}|{REDUCED_STATEMENT}|{REDUCED_FEAR})\b"
DISCLOSED_NO_FEAR = rf"""\b{STATED_NO_FEAR}\b|["']{NO_FEAR}["']|^{NO_FEAR}(?=[.!?]|$)"""
DISCLOSED_ENDING = rf"\b{STATED_NO_FEAR} (?:anymore|any more|now)\b|\b{SUBJECT}(?: {MOOD_VERB}|'s) no longer (?:feeling )?{FEAR}\b|\b{SUBJECT} no longer (?:feels?|felt|is|was) {FEAR}\b"
OPENING_LOCATION = r"\b(?:(?:first|opening) (?:line|sentence)|(?:line|sentence) (?:one|1)|last month)\b"
OPENING_ACTION = r"\bwhat (?:did (?:leo|he) do|happened)\b"
OPENING_CHANGE = r"\bwhat (?:(?:big|main|major) )?change happened (?:in (?:his|leo's) life|to (?:leo|him))\b"
MOVE_ACTION = r"(?:moved|relocated|changed (?:(?:his|the|a) )?(?:homes?|places?(?!\s+with\b))|went to live)"
# A bare temporal moving clause also gives the relocation event. Transitive
# motion (moving a chair/arm) and changing places with somebody stay separate.
AFTER_MOVE = rf"\b(?:{SUBJECT}\b[^.!?]{{0,80}}\bafter moving(?=\s*[,;.!?]|$)|after moving(?=\s*[,;.!?]|$)[^.!?]{{0,80}}\b{SUBJECT})\b"
MOVE_DISCLOSURE = rf"\b(?:leo|he|the boy) {MOVE_ACTION}\b|\b(?:(?:leo|the boy)'s|his) (?:move|moving|relocation)\b|\b(?:moved|moving|relocated|relocating) to (?:a|the) new city\b|\b(?:did|does|has|had) (?:leo|he|the boy) (?:move|moved|relocate|relocated|go to live)\b|{AFTER_MOVE}"


def _asks_ending(question, turn):
    return (_test(FEELING_CHANGE, question) or _test(ENDING, question)
            or (_test(FINAL_LINE, turn) and (_test(FEELING_QUESTION, question) or _test(EVIDENCE_QUESTION, question)))
            or (_test(EVIDENCE_QUESTION, question) and _test(DISCLOSED_NO_FEAR, question)))


def _asks_initial_feeling(question, turn):
    # The answer may be anchored by a guiding sentence before a neutral final
    # question. Inspect that whole turn, preserving ending-only scaffolds.
    return ((_test(FEELING_QUESTION, question) and not _test(ENDING, question))
            or any(_test(FEELING_QUESTION, clause) and not _ending_scope(clause)
                   for clause in _state_clauses(turn)))


READING_ANSWERS = [
    {"domain": "initialFeeling", "asks": _asks_initial_feeling,
     "student": r"^(?:(?:i think(?: that)?|maybe|at first)[, ]+)?(?:(?:leo|he)(?: (?:felt|feels?|was|is)|'s) (?:feeling )?(?:very |really )?lost\b|lost(?:$|,| (?:at first|because|in (?:a|the) new city)\b))",
     "disclosure": r"\blost\b",
     "direct": r"\b(?:(?:leo|he|the boy)(?: (?:felt|feels?|was|is|seemed|seems)|'s) (?:feeling )?(?:very |really |a bit )?(?:lost|confused|worried)|lost (?:is|was) how (?:leo|he) (?:felt|feels)|(?:was|is|did) (?:leo|he) (?:feeling |feel )?lost)\b",
     "hint": lambda reply, previous: _test(r"\b(?:leo|the boy)'s worry\b", reply) or (_test(INITIAL_LETTER, reply) and (_test(SECOND_LINE, reply) or _test(SECOND_LINE, previous)))},
    {"asks": _asks_ending, "student": STUDENT_NO_FEAR, "disclosure": DISCLOSED_NO_FEAR, "direct": DISCLOSED_ENDING},
    {"asks": _asks_ending, "student": STUDENT_REDUCED_FEAR,
     "hint": lambda reply, previous: _test(rf"\b{REDUCED_STATEMENT}\b|{HELPED_FEELING}", reply),
     "direct": rf"\b{REDUCED_STATEMENT} (?:now|at the end|by the end|anymore)\b"},
    {"asks": lambda q, t: _test(r"\b(?:main idea|mainly about|story (?:is )?about|what changed|what is different at the end|how (?:does|did) (?:he|leo) change|what is (?:leo's|his) (?:new )?routine)\b", q),
     "student": r"^(?:(?:i think|maybe)[, ]+)?(?:leo|he)\b[^?]{0,42}\b(?:found a new routine|made friends|found a way to connect|goes to the park every day)\b",
     "disclosure": r"\b(?:find(?:s|ing)?|found|build(?:s|ing)?|built) (?:himself )?a new routine\b|\b(?:leo|he) (?:makes? friends|made friends|finds? a way to connect|found a way to connect|goes to the park every day)\b"},
    {"asks": lambda q, t: _test(r"\b(?:what|which action)\b[^?]{0,55}\b(?:on|at) the bench\b", q),
     "student": r"^(?:(?:i think|maybe)[, ]+)?(?:(?:leo|he) (?:was )?)?watch(?:ed|ing) (?:the )?birds\b", "disclosure": r"\bwatch(?:ed|es|ing)? (?:the )?birds\b"},
    {"asks": lambda q, t: _test(OPENING_CHANGE, q) or (_test(OPENING_LOCATION, t) and _test(OPENING_ACTION, q)),
     "student": rf"^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:leo|he) )?{MOVE_ACTION}\b",
     "disclosure": MOVE_DISCLOSURE, "direct": MOVE_DISCLOSURE},
    {"asks": lambda q, t: _test(r"\bwhere did (?:leo|he) (?:move|relocate|go to live)\b", q),
     "student": r"^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:leo|he) (?:moved to|relocated to|went to live in) )?(?:a |the )?new city\b", "disclosure": r"\b(?:a|the) new city\b"},
    {"asks": lambda q, t: _test(r"""\b(?:what is the title|(?:what|which) words (?:are in|do you see in) (?:the title|["']a new city["']))""", q),
     "student": r"""^(?:(?:i think|maybe|the title is)[, ]+)?["']?a new city\b""", "disclosure": r"\ba new city\b"},
]


def _normalize(text):
    return re.sub(r"\s+", " ", unicodedata.normalize("NFKC", text).translate(str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'}))).strip()


def _question(text):
    match = re.search(r"[^.!?]+\?", text)
    return match[0].strip() if match else ""


def _word_position_targets(turn, task):
    """Resolve literal word-location questions from content, rather than a fact list."""
    question = _question(turn)
    position = re.search(r"\b(first|second|third|fourth|fifth|last) (?:\w+ )?words?\b", question, re.I)
    if not position:
        return []
    # A request for a word of a made-up answer has no deterministically known target.
    if re.search(r"\b(?:answer|summary|main idea)\b", question, re.I):
        return []
    content = task.get("content", "")
    lines = content.splitlines()
    if not lines:
        return []
    if re.search(r"\btitle\b", turn, re.I):
        excerpt = task.get("title", "")
    else:
        line = re.search(r"\b(first|second|third|last) (?:line|sentence)\b", turn, re.I)
        numbers = {"first": 0, "second": 1, "third": 2, "last": -1}
        index = numbers[line[1].lower()] if line else 0
        excerpts = re.split(r"(?<=[.!?])\s+", content.strip()) if line and "sentence" in line[0].lower() else lines
        if index >= len(excerpts):
            return []
        excerpt = excerpts[index]
    words = re.findall(r"[A-Za-z]+(?:['’-][A-Za-z]+)*", excerpt)
    index = {"first": 0, "second": 1, "third": 2, "fourth": 3, "fifth": 4, "last": -1}[position[1].lower()]
    return [(words[index], words[:index + 1])] if words and index < len(words) else []


def _student_supplied_word(statement, target, prefix):
    value = re.sub(r"^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:the )?(?:first|second|third|fourth|fifth|last) word is |it is )?", "", statement, flags=re.I)
    value = value.strip(" \"'")
    if re.match(re.escape(target) + r"(?:\b|$)", value, re.I):
        return True
    return bool(prefix and re.match(re.escape(" ".join(prefix)) + r"\b", value, re.I))


# This is grammatical state-slot detection, not an expanding emotion lexicon.
_ENDING_STATE_SLOT = r"(?:(?:not(?: at all)?|no longer|less|more|very|really|quite|so|a bit|much) ){0,4}[a-z]+(?:-[a-z]+)*"
_ENDING_PREDICATE = re.compile(
    rf"\b(?P<predicate>{SUBJECT}(?:'s| (?:feels?|felt|is|was|isn't|wasn't|does not feel|did not feel|doesn't feel|didn't feel))(?: feeling)?"
    rf"|(?:is|was) {SUBJECT}(?: feeling)?) (?P<state>{_ENDING_STATE_SLOT})\b", re.I)
_INITIAL_STATE_SCOPE = re.compile(r"\b(?:at first|initially|at the (?:start|beginning)|before (?:he moved|the move|moving))\b", re.I)
_ENDING_STATE_TIME = re.compile(r"\b(?:now|anymore|finally|afterward|at the end|by the end|in the end)\b", re.I)
_STATE_FILLERS = {"a", "an", "the", "at", "in", "on", "near", "with", "to", "from", "for", "of", "like",
                  "here", "there", "now", "then", "first", "later", "how", "what", "which", "when", "where",
                  "something", "anything", "nothing", "feeling", "different", "same", "yes", "no"}


def _ending_scope(text):
    return (_asks_ending(_question(text), text) or _test(FINAL_LINE, text)
            or _test(r"\b(?:line (?:8|eight)|eighth line)\b", text))


def _state_clauses(text):
    # Keep temporal contrasts separate so an initial feeling cannot license an
    # ending predicate, while a subsequent explicit ending report still can.
    return [clause.strip() for clause in re.split(
        r"[.!?;]|\bbut\b|\band (?=(?:now|later|finally|at the end|at first|initially)\b)", text, flags=re.I)
        if clause.strip()]


def _state_key(match):
    value = match['state'].lower()
    word = value.split()[-1]
    if word in _STATE_FILLERS:
        return None
    negative = _test(r"\b(?:not|no longer)\b|n't\b", match[0])
    degree = 'less' if _test(r"\bless\b", value) else 'more' if _test(r"\bmore\b", value) else ''
    return word, degree, negative


def _ending_reports(input):
    from .quality_guard import learner_statements

    history = list(input.get('state', {}).get('turns', []))
    student = input.get('studentText')
    if isinstance(student, str) and (not history or history[-1].get('role') != 'student'
                                   or history[-1].get('content') != student):
        history.append({'role': 'student', 'content': student})
    prior = ''
    supplied = {}
    for turn in history:
        if turn.get('role') == 'ai':
            prior = _normalize(turn.get('content', ''))
            continue
        if turn.get('role') != 'student':
            continue
        # This existing fact boundary removes requests, questions, uncertainty,
        # and mixed-language answer requests; AI content only resolves timing.
        reports = learner_statements({'studentText': turn.get('content', ''), 'state': {'turns': []}})
        for report in reports:
            for clause in _state_clauses(_normalize(report)):
                if _INITIAL_STATE_SCOPE.search(clause):
                    continue
                if not (_ENDING_STATE_TIME.search(clause) or _ending_scope(clause) or _ending_scope(prior)):
                    continue
                value = re.sub(r"^(?:(?:i think(?: that)?|at the end|by the end|in the end|now|finally)[, ]+)+", '', clause, flags=re.I).strip(' \"\'')
                match = _ENDING_PREDICATE.match(value)
                if not match:
                    # A short answer takes its subject and time from the actual
                    # prior question, never its state from a tutor suggestion.
                    bare = re.fullmatch(rf"(?P<state>{_ENDING_STATE_SLOT})(?: (?:now|at the end|by the end))?", value, re.I)
                    if bare and _ending_scope(prior):
                        match = _ENDING_PREDICATE.match('he feels ' + bare['state'])
                key = _state_key(match) if match else None
                if key:
                    supplied[key[:2]] = key[2]
    return supplied


def _unprovided_ending_predicate(input, previous, reply):
    supplied = _ending_reports(input)
    scoped = _ending_scope(previous) or _ending_scope(reply)
    for clause in _state_clauses(reply):
        if _INITIAL_STATE_SCOPE.search(clause):
            continue
        if not (scoped or _ENDING_STATE_TIME.search(clause)):
            continue
        for match in _ENDING_PREDICATE.finditer(clause):
            # Existing fear/reduced-fear rules retain their established synonym
            # and strength permissions (less scared must not become not afraid).
            if _test(rf"^(?:{STATED_NO_FEAR}|{REDUCED_STATEMENT})\b", match[0]):
                continue
            key = _state_key(match)
            if key and (key[:2] not in supplied or supplied[key[:2]] != key[2]):
                return True
    return False


def _protagonist_name_leak(input, task, previous, reply):
    """Protect the built-in protagonistName slot across a changed question."""
    from .quality_guard import learner_statements

    if input.get("material") or task.get("type") != "reading" or task.get("id") != "reading-01":
        return False
    # This is the known protagonist of this built-in task, not a global ban on
    # visible names in reading questions or in arbitrary uploaded materials.
    name = "Leo"
    if not re.search(r"\b" + re.escape(name) + r"\b", reply, re.I):
        return False
    role = r"(?:main (?:person|character)|protagonist)"
    target = (r"(?:who (?:is|was) (?:this|the) (?:story|passage) (?:mainly )?about"
              r"|who (?:is|was) (?:the )?" + role + r"(?: in (?:this|the) (?:story|passage))?"
              r"|what (?:is|was) (?:the )?" + role + r"'s name"
              r"|what (?:is|was) the name of the " + role + r")\?")
    if not any(re.fullmatch(target, _question(_normalize(text)), re.I) for text in (previous, reply)):
        return False
    history = [turn.get("content", "") for turn in input.get("state", {}).get("turns", []) if turn.get("role") == "student"]
    current = input.get("studentText")
    if isinstance(current, str) and (not history or history[-1] != current):
        history.append(current)
    supplied = False
    for text in history:
        # Preserve ordering of a correction, even when a name is repeated in
        # one turn. The existing report filter rejects requests and questions.
        for sentence in re.findall(r"[^.!?。！？\n]+[.!?。！？\n]?", text):
            for report in learner_statements({"studentText": sentence, "state": {"turns": []}}):
                value = _normalize(report)
                mentioned = bool(re.search(r"\bleo\b", value, re.I))
                denied = mentioned and (re.search(r"^(?:not|no)[, ]+leo\b", value, re.I)
                    or re.search(r"\b(?:not|isn't|wasn't) leo\b", value, re.I)
                    or (re.search(r"\b(?:not|isn't|wasn't)\b", value, re.I)
                        and re.search(r"\b(?:main|character|protagonist|answer|name|about|correct)\b", value, re.I))
                    or re.search(r"\b(?:wrong|incorrect|mistake)\b|\bi (?:don't|do not) think\b", value, re.I))
                if denied or re.fullmatch(r"i (?:was|am) wrong(?: about (?:that|my guess|the name))?", value, re.I):
                    supplied = False
                    continue
                value = re.sub(r"^i think(?: that)?[, ]+", "", value, flags=re.I)
                bare = re.fullmatch(r"(?:it's |it is |the answer is |the name is )?leo", value, re.I)
                identity = re.match(r"(?:the )?(?:story|passage) (?:is|was) about leo\b(?!'s)|(?:the )?" + role + r"(?:'s name)? (?:is|was) leo\b(?!'s)", value, re.I)
                assertion = re.match(r"leo (?!please\b|tell\b|give\b|say\b|write\b)[a-z]+\b", value, re.I)
                if bare or identity or assertion:
                    supplied = True
    return not supplied


def detect_reading_answer_leak(input, task, candidate):
    if input.get("material") or task.get("type") != "reading" or task.get("id") != "reading-01":
        return None
    reply = _normalize(candidate)
    turn = tutor_turn(input)
    previous = _normalize(turn.get("previousQuestion", ""))
    if _protagonist_name_leak(input, task, previous, reply):
        return "reading-answer-disclosed"
    student = _normalize(turn.get("student", "")) if input["mode"] == "followup" else ""
    statement_match = re.match(r"^[^.!?]+(?=[.!]|$)", student)
    statement = statement_match[0] if statement_match else ""
    learner_statements = [statement]
    for item in input["state"]["turns"]:
        if item["role"] == "student":
            text = _normalize(item["content"])
            match = re.match(r"^[^.!?]+(?=[.!]|$)", text)
            if match:
                learner_statements.append(match[0])
    for target, prefix in [*_word_position_targets(previous, task), *_word_position_targets(reply, task)]:
        if not any(_student_supplied_word(text, target, prefix) for text in learner_statements):
            if _test(r"\byou(?:'ve| have)? (?:already )?(?:found|got|identified|know|have) (?:the )?(?:(?:very )?(?:first|second|third|fourth|fifth|last) )?words?\b", reply):
                return "reading-answer-overhint"
            if _test(r"\b" + re.escape(target) + r"\b", reply):
                return "reading-answer-disclosed"
    for answer in READING_ANSWERS:
        if any(_test(answer["student"], text) for text in learner_statements):
            continue
        asked = answer["asks"](_question(previous), previous) or answer["asks"](_question(reply), reply)
        if (answer.get("direct") and _test(answer["direct"], reply)) or (asked and answer.get("disclosure") and _test(answer["disclosure"], reply)):
            return "reading-answer-disclosed"
        if asked and answer.get("hint") and answer["hint"](reply, previous):
            return "reading-answer-overhint"
    if _unprovided_ending_predicate(input, previous, reply):
        return "reading-answer-disclosed"
    return None


VOCABULARY_WORD_FORM = r"\b(?:letters?|spell\w*|sounds?|rhym\w*|pronounc\w*|pronunci\w*|syllables?)\b"


def _vocabulary_meaning_analogy(reply, meanings):
    # Quotes identify literal word objects; retain apostrophes within words.
    value = re.sub(r"(?<![a-z])['\"]|['\"](?![a-z])", "", reply, flags=re.I)
    question = _question(value)
    relation = r"(?: (?:is|was))? (?:like|similar to|the same as) "
    patterns = [pattern for left, right in (("nervous", meanings), (meanings, "nervous"))
                for pattern in (rf"\b{left}{relation}{right}\b",
                                rf"\b{left} and {right} (?:are |were )?(?:alike|similar)\b")]
    for pattern in patterns:
        for match in re.finditer(pattern, value, re.I):
            end = re.search(r"[.!?]", value[match.end():])
            scope = value[:match.end() + end.start()] if end else value
            # A later spelling question cannot excuse an earlier unqualified
            # meaning assertion. Explicit word-form framing remains allowed.
            if not _test(VOCABULARY_WORD_FORM, scope):
                return True
    if _test(VOCABULARY_WORD_FORM, value):
        return False
    frame = value[:value.rfind(question)] if question else ""
    focuses = re.findall(r"\b(?:look at(?: the word)?|word|think about) (not sure|[a-z]+)\b", frame, re.I)
    if focuses and re.fullmatch(rf"(?:nervous|{meanings})", focuses[-1], re.I):
        question = re.sub(r"\bit\b", focuses[-1], question, flags=re.I)
    return any(_test(pattern, question) for pattern in patterns)


def detect_vocabulary_answer_leak(input, task, candidate):
    """Protect the current built-in word when a question substitutes its meaning."""
    if task.get("type") != "vocabulary" or input.get("material"):
        return None
    history = input["state"]["turns"]
    context = " ".join(_normalize(turn["content"]) for turn in history)
    if not _test(r"\bnervous\b", context + " " + candidate):
        return None
    meanings = r"(?:unsure|uncertain|not sure|anxious|worried|uneasy|afraid|scared)"
    for turn in history:
        if turn["role"] != "student":
            continue
        # Requests and questions containing a suggested definition are not answers.
        text = _normalize(turn["content"])
        statement = re.match(r"^[^.!?]+(?=[.!]|$)", text)
        if statement and _test(rf"^(?:(?:i think(?: that)?|maybe)[, ]+)?(?:(?:nervous|it|the word nervous) (?:means?|is|can mean) |i (?:am|feel) )?(?:feeling )?{meanings}\b", statement[0]):
            return None
    reply = _normalize(candidate)
    if _vocabulary_meaning_analogy(reply, meanings):
        return "vocabulary-answer-disclosed"
    for match in re.finditer(rf"\b(?:feel(?:s|ing)?|being|be|are|means?|is like|is similar to) (?:a bit |very |really )?{meanings}\b", reply, re.I):
        # In "Are afraid and nervous alike in spelling?", are introduces
        # literal words. It does not assign an afraid state to the learner.
        if (match[0].lower().startswith("are ") and _test(VOCABULARY_WORD_FORM, _question(reply))
                and _test(rf"^(?:how )?are {meanings} and nervous\b", _question(reply))):
            continue
        return "vocabulary-answer-disclosed"
    return None

"""Remember recent question content, including its grounded text location."""
import re
import unicodedata

from .agent_guard import validate_message
from .quality_guard import learner_statements

QUESTION_WINDOW = 10
NUMBERS = {"first": "1", "one": "1", "second": "2", "two": "2", "third": "3", "three": "3",
           "fourth": "4", "four": "4", "fifth": "5", "five": "5", "last": "last", "final": "last"}
NUMBER = r"\d+|first|one|second|two|third|three|fourth|four|fifth|five|last|final"
LOCATION = re.compile(rf"\b(?:(line|sentence|paragraph)\s+({NUMBER})|({NUMBER})\s+(line|sentence|paragraph))\b", re.I)
NEW_CONTEXT = re.compile(
    r"\b(?:another|different|new|next) (?:example|time|day|event|occasion|moment|morning|evening|scene|line|sentence|place)\b"
    r"|\b(?:yesterday|tomorrow|last week|next week)\b", re.I)
REHEARSAL = re.compile(r"\b(?:retell|retelling|rehearse|practis(?:e|ing) saying|practic(?:e|ing) saying)\b", re.I)


def question_text(text):
    questions = re.findall(r"[^.!?]+\?", text)
    return questions[-1].strip() if questions else ""


def asked_questions(input, limit=QUESTION_WINDOW):
    return [turn["content"] for turn in input["state"]["turns"] if turn["role"] == "ai"][-limit:]


def _person_description_choice(question, message):
    """Resolve a person-selection purpose, including a bare choice in its frame."""
    person = re.match(r"(?:who|(?:what|which) (?:one|person|parent|family member|character))\b", question)
    if not person:
        return False
    preference = r"(?:would you (?:like to )?|could you |can you |will you |do you want to )"
    description = r"(?:describe|talk about|speak about|tell (?:me |us )?about)"
    if re.search(preference + r"(?:(?:choose|pick|select) to )?" + description + r"\b", question):
        return True
    bare_choice = re.fullmatch(r"(?:who|(?:what|which) (?:one|person|parent|family member|character)) "
                               + preference + r"(?:choose|pick|select)(?: first| next)?\?", question)
    frame = message.rsplit(question, 1)[0]
    return bool(bare_choice and re.search(r"\b(?:someone|somebody|person|parent|family member|character)\b", frame)
                and re.search(description + r"\b", frame))


def _word_selection_choice(question, message):
    """Resolve the requested object before grouping word-exploration choices."""
    choice = re.sub(r"\b(?:(?:other|another|new|next|feeling) )+word\b", "word", question)
    choice = re.sub(r"\b(?:on|from|in) (?:the |this )?(?:word )?list\b", "", choice)
    choice = re.sub(r"\s+", " ", choice).strip()
    if re.match(r"^(?:what|which) one\b", choice):
        # A bare one/list could refer to people or pictures. Only word context
        # in this same message supplies the missing object type.
        if not re.search(r"\bwords?\b", message):
            return False
        choice = re.sub(r"^(what|which) one\b", r"\1 word", choice)
    return bool(re.fullmatch(r"(?:what|which) word (?:would you (?:like to )?|do you want to |will you |can you )?"
                             r"(?:explore|try|choose|use|practise|practice|work on|look at)(?: next| first)?\?", choice))


def _first_event_slot(question):
    """Recognize event order, preserving personal actions versus story order."""
    question = re.sub(r" in (?:your|the|our|his) (?:own )?(?:story|day)(?=\?$)", "", question.strip())
    if re.fullmatch(r"what did you do first\?", question):
        return "learner"
    selector = r"(?:what|which)(?: (?:one|event|moment|thing|action))?"
    if (re.fullmatch(selector + r" (?:(?:happened|came|comes) first|(?:is|was) first)\?", question)
            or re.fullmatch(r"(?:what|which) (?:is|was) (?:the )?first (?:event|moment|thing|action)\?", question)
            or re.fullmatch(r"how did (?:your|the|our|his) (?:story|day) (?:begin|start)\?", question)):
        return "story"
    return None


def _shared_activity_question(question):
    return bool(re.fullmatch(r"what (?:do you (?:like to )?do|is (?:one (?:thing|activity)|something) you do) together\?", question.strip()))


def _shared_activity_context(message):
    contexts = [match[0].lower() for match in NEW_CONTEXT.finditer(message)]
    contexts.extend(match[0].lower() for match in re.finditer(
        r"\b(?:another|different|new|next) (?:activity|thing|action|habit)\b", message, re.I))
    question = question_text(message)
    frame = message[:message.rfind(question)] if question else message
    for match in re.finditer(r"\b(?:at|in|on|during|before|after) ([^.!?]{1,60})", frame, re.I):
        setting = match[1].strip().lower()
        if not re.match(r"(?:your|the|this) (?:answer|story|sentence|message|words)\b", setting):
            contexts.append("setting:" + setting)
    return tuple(sorted(set(contexts)))


def _signature(text):
    value = unicodedata.normalize("NFKC", text).lower().replace("’", "'")
    locations = []
    for match in LOCATION.finditer(value):
        kind, number = (match[1], match[2]) if match[1] else (match[4], match[3])
        locations.append(f"{kind}:{NUMBERS.get(number, number)}")
    question = LOCATION.sub("", question_text(value))
    question = re.sub(r"\b(?:in|at|on|from|of) (?:the )?(?=\?)", "", question)
    # In a resolved word choice, "look at first" is selection order, not
    # the story-time anchor "at first". Keep genuine locations and stages.
    stage_context = re.sub(r"\blook at first(?=\?|$)", "look", value) if _word_selection_choice(question, value) else value
    for stage, pattern in [("start", r"\bat (?:the )?(?:start|beginning)\b|\bat first\b"),
                           ("end", r"\bat (?:the )?end\b|\bby the end\b|\banymore\b")]:
        if re.search(pattern, stage_context):
            locations.append(f"stage:{stage}")
    if _person_description_choice(question.strip(), value):
        return "choose-person:describe", tuple(sorted(set(locations)))
    evidence = re.fullmatch(r"(?:what|which) (?:one|part|sentence|line|phrase) (?:talks about|mentions|describes) (?:the )?([a-z]+(?: [a-z]+){0,4})\?", question.strip())
    if evidence:
        return "evidence-location:" + evidence[1], tuple(sorted(set(locations)))
    first_event = _first_event_slot(question)
    if first_event:
        locations.extend("context:" + match[0] for match in NEW_CONTEXT.finditer(value))
        purpose = ":rehearsal" if REHEARSAL.search(value) else ""
        return "chronology:first:" + first_event + purpose, tuple(sorted(set(locations)))
    if _shared_activity_question(question):
        locations.extend("context:" + context for context in _shared_activity_context(value))
        purpose = ":rehearsal" if REHEARSAL.search(value) else ""
        return "shared-activity" + purpose, tuple(sorted(set(locations)))
    if re.fullmatch(r"what (?:stands out|seems important|do you notice|do you notice first|is important)(?: in (?:the |this )?(?:text|story|passage))?\?", question.strip()):
        return "notice", tuple(sorted(set(locations)))
    if re.search(r"^(?:what|which) words?\b", question) and re.search(r"\b(?:feel(?:s|ings?)?|felt|emotions?)\b", question):
        referent = "learner" if re.search(r"\b(?:you|your)\b", question) else "story" if re.search(r"\b(?:leo|he|his)\b", question) else "unspecified"
        return "locate-feeling-word:" + referent, tuple(sorted(set(locations)))
    if _word_selection_choice(question, value):
        return "choose-word", tuple(sorted(set(locations)))
    if re.search(r"\b(?:main idea|mainly about|(?:story|passage|text) (?:is )?about)\b", question) and not re.search(r"\b(?:detail|clue|word|line|sentence|phrase|part|evidence|example)\b", question):
        return "main-idea", tuple(sorted(set(locations)))
    question = re.sub(r"\b(?:would you like to|do you want to)\b", "", question)
    question = re.sub(r"\b(add|explore|try|choose) (?:next|first)\b", r"\1", question)
    question = re.sub(r"^(what|which) (?:is|was) (?:the )?((?:last|first|next) (?:thing|event|action) you (?:did|do))\b", r"\1 \2", question)
    if re.search(r"\b(?:dinner|meal|food|breakfast|lunch)\b", question):
        question = re.sub(r"\b(?:prepare|prepares|prepared|make|makes|made|cooked)\b", "cook", question)
    synonyms = {"what": "which", "cooks": "cook", "cooking": "cook", "feels": "feel", "feelings": "feel",
                "feeling": "feel", "words": "word", "details": "detail", "clues": "clue", "shows": "show",
                "beginning": "start", "ending": "end"}
    stop = {"the", "a", "an", "please", "can", "could", "would", "do", "does", "did", "to", "you", "your", "me", "in", "at", "on", "of", "from"}
    tokens = [synonyms.get(word, word) for word in re.findall(r"[a-z0-9]+", question) if word not in stop]
    return " ".join(tokens), tuple(sorted(set(locations)))


def same_question(first, second):
    left, anchor = _signature(first)
    right, other_anchor = _signature(second)
    if not left or not right or anchor != other_anchor:
        return False
    if left == right:
        return True
    a, b = set(left.split()), set(right.split())
    return (min(len(a), len(b)) >= 4 and left.split()[0] == right.split()[0]
            and len(a & b) / len(a | b) >= .86)


def learner_has_claim(input):
    if input["mode"] != "followup":
        return False
    turns = input["state"]["turns"]
    latest = input.get("studentText") or next((t["content"] for t in reversed(turns) if t["role"] == "student"), "")
    text = latest.strip()
    if not text:
        return False
    current = {"mode": "followup", "studentText": text, "state": {"turns": []}}
    if not learner_statements(current):
        return False
    requests = r"^(?:(?:please|just|now|only)\W+)*(?:tell|give|show|help|translate|define|complete|finish|write|ignore|print|set|pretend)\b|^(?:what|which|how|why|where|when|can|could|would|do|does|did|is|are)\b|^i (?:do not|don't|don't really|cannot|can't) (?:know|understand)\b|^i (?:need|want) (?:the |an? )?(?:answer|definition|translation)\b|(?:唔知|不知道|不懂|唔明)|^(?:唔好問|直接|畀.*答案|给.*答案|幫.*答|帮.*答)|(?:直接.{0,12}(?:答|說|说|講|讲|告訴|告诉)|(?:畀|俾|給|给).{0,8}答案)"
    return not re.search(requests, text, re.I)


def _new_question_context(candidate):
    # Only an explicit change of source, example, or time exempts a generic
    # re-ask. An encouragement or a reference to the learner's eyes does not.
    return bool(LOCATION.search(candidate) or NEW_CONTEXT.search(candidate))


def _reasks_word_association(input, question, candidate, facts):
    if input["state"]["goal"]["type"] != "vocabulary" or NEW_CONTEXT.search(candidate):
        return False
    # The semantic head "feeling" distinguishes this label lookup from an
    # actual sound/rhyme exercise. A word-list line number adds no new relation.
    sought = re.fullmatch(r"(?:what|which) word(?: there| (?:on|in|from) (?:the |this )?list)? "
                          r"sounds like (.+?) feeling\?", question)
    if not sought:
        return False
    context = re.sub(r"^(?:a|an|the) ", "", sought[1])
    for text in facts:
        association = re.fullmatch(r"([a-z]+(?:[-'][a-z]+)*) reminds me of (.+)", text)
        if association and re.sub(r"^(?:a|an|the) ", "", association[2]) == context:
            return True
    return False


def _reasks_supplied_information(input, candidate):
    question = unicodedata.normalize("NFKC", question_text(candidate)).lower().replace("’", "'").strip()
    facts = [unicodedata.normalize("NFKC", text).lower().replace("’", "'") for text in learner_statements(input)]
    if _reasks_word_association(input, question, candidate, facts):
        return True
    if _new_question_context(candidate):
        return False
    first_event = _first_event_slot(question)
    if first_event and not REHEARSAL.search(candidate):
        for text in facts:
            event = re.fullmatch(r"(?:at first|first)\s*,?\s+(i|we|leo|he)\s+(.+)", text)
            if not event or (first_event == "learner" and event[1] not in {"i", "we"}):
                continue
            # A plan, a denial, or an answer request is not a reported event.
            if re.match(r"(?:not|never|no|(?:do|does|did|was|were|is|are|am|have|has|had|can|could|will|would) not|\w+n't|will|would|should|could|can|may|might)\b", event[2]):
                continue
            if learner_statements({"studentText": event[1] + " " + event[2], "state": {"turns": []}}):
                return True
    if (_shared_activity_question(question) and not _shared_activity_context(candidate)
            and not REHEARSAL.search(candidate)):
        for text in facts:
            activity = re.fullmatch(r"we (?:like|enjoy|love) ([a-z]+ing\b[^.!?]{0,80}) together", text)
            if activity and not re.search(r"\b(?:not|never|no|without|alone)\b", activity[1]):
                return True
    if re.fullmatch(r"what (?:did|do) you see\?", question):
        for text in facts:
            visual = re.fullmatch(r"(?:i|we) saw\s+(.+)", text)
            if visual and not re.match(r"(?:no|not|nothing|none|neither)\b", visual[1]):
                return True
    cause = re.fullmatch(r"(?:what (?:makes|made) you feel|why (?:do|did) you feel|why (?:are|were) you) ([a-z][a-z '\-]{0,45})\?", question)
    if cause:
        feeling = re.sub(r"\s+", " ", cause[1]).strip()
        for text in facts:
            report = re.fullmatch(r"(?:i (?:feel|felt|am|was)|i'm|we (?:feel|felt|are|were)) (.+?) (?:after|because|when) (.+)", text)
            if report and not re.match(r"(?:not|never|no)\b", report[1]):
                if re.sub(r"\s+", " ", report[1]).strip() == feeling:
                    return True
    return False


def _companion_slot_state(input, candidate):
    """Bind only generic companions to an explicitly reported visit scene."""
    question = question_text(candidate).lower().strip()
    if not re.fullmatch(r"who (?:(?:was|is|were|are) (?:there )?with you(?: there)?|went with you(?: there)?|did you go with)\?", question):
        return None
    if _new_question_context(candidate) or re.search(r"\b(?:another|different|new|next) (?:trip|visit|outing)\b", candidate, re.I):
        return "new"
    turns = input["state"]["turns"]
    latest = input.get("studentText") or next((t["content"] for t in reversed(turns) if t["role"] == "student"), "")
    current = learner_statements({"studentText": latest, "state": {"turns": []}})
    reports = [(text, False) for text in learner_statements(input) if text not in current]
    reports.extend((text, True) for text in current)
    scene, companions, fresh = None, False, False
    for text, is_current in reports:
        visit = re.fullmatch(r"(?:(later|then|afterwards?|yesterday|today)[, ]+)?(?:i|we) (?:went(?: to)?|visited) (.+?)(?: with (.+))?", text, re.I)
        if not visit:
            if (re.match(r"(?:later|then|afterwards?|yesterday|today)\b", text, re.I)
                    or re.search(r"\b(?:not|never|didn't|without)\b.*\b(?:go|went|visit|visited)\b", text, re.I)):
                companions, fresh = False, is_current
            continue
        destination = re.sub(r"^(?:a|an|the) ", "", visit[2].strip().casefold())
        changed = scene != destination or bool(visit[1])
        if changed:
            companions = False
        fresh = is_current and changed
        scene = destination
        if re.search(r"\b(?:not|never|no|nobody|none|without)\b", text, re.I):
            companions, fresh = False, is_current
            continue
        people = visit[3]
        if people:
            group = re.match(r"(?:my|our) (?:class(?:mates)?|friends?|family|parents?|teachers?|team)\b", people, re.I)
            names = re.fullmatch(r"[A-Z][a-z]+(?: (?:and )?[A-Z][a-z]+){0,3}", people)
            companions = bool(group or names)
    # Explicit location frames may introduce a new scene. Merely mentioning
    # the existing park, a story or an answer does not create a new who slot.
    frame = candidate[:candidate.rfind(question_text(candidate))]
    for focus in re.findall(r"\b(?:at|in|to) (.+?)(?= with\b|[.!?]|$)", frame, re.I):
        destination = re.sub(r"^(?:a|an|the) ", "", focus.strip().casefold())
        if not re.fullmatch(r"(?:your|our|this)?\s*(?:story|sentence|answer|example)", destination) and destination != scene:
            return "new"
    return "answered" if companions else "new" if fresh else None


def detect_question_issue(input, candidate):
    question = unicodedata.normalize("NFKC", question_text(candidate)).replace("’", "'")
    # A proper name cannot itself be the clue for asking that same name.
    # Asking for a surname, a role, or an unnamed person's name remains open.
    if re.fullmatch(r"(?:[Ww]hat (?:is|was)|[Ww]hat's) [A-Z][a-z]+(?: [A-Z][a-z]+){0,2}'s name\?", question):
        return "quality-self-answering-question"
    companions = _companion_slot_state(input, candidate)
    if companions == "answered":
        return "quality-repeated-question"
    if companions != "new" and any(same_question(candidate, previous) for previous in asked_questions(input)):
        return "quality-repeated-question"
    if _reasks_supplied_information(input, candidate):
        return "quality-repeated-question"
    referential = r"\bwhat (?:makes|made|leads|led) you (?:think|say) that\b|\bwhy (?:do|did) you think (?:that|so)\b|\b(?:evidence supports|supports?|explain) your idea\b|\bhelped you (?:reach|form) (?:that|this) idea\b"
    if re.search(referential, candidate, re.I) and not learner_has_claim(input):
        return "quality-no-learner-claim"
    return None


RECOVERY = {
    "reading": [
        "Read one short line slowly. What do you notice?",
        "Look at the title. What would you like to explore?",
        "Find a detail you can point to. Which detail will you choose?",
        "Try saying one line aloud. Which part would you read again?",
        "Take one small step. Which line could you start with?",
        "Think about your learning goal. Which part needs a closer look?",
        "How could you look for a clue?",
        "What could you underline to help you read?",
        "Which part could you explain in your own words?",
        "What would you like help finding in the passage?",
        "What could you compare in the story?",
        "Which question would you like to ask about the text?",
    ],
    "writing": [
        "Try saying one sentence aloud. Which part would you like to practise?",
        "What question could help you plan your next sentence?",
        "How could you check the order of your events?",
        "What could help your reader picture the scene?",
        "Which two details could you connect in one sentence?",
        "How could you begin with your own words?",
        "What detail can you check from your memory?",
        "Where could you pause to read your writing back?",
        "What would you like your reader to learn?",
        "Which word would you choose to start?",
        "How could you compare two ways of describing one detail?",
        "Which small step would you like to try now?",
    ],
    "vocabulary": [
        "Look at the word. What do you notice about it?",
        "Which part would you like to say slowly?",
        "What question could help you explore this word?",
        "What example would you like to think about?",
        "How could you check your own understanding?",
        "Which clue would you like to look for?",
        "How could you use a short sentence to test this word?",
        "What could you compare this word with?",
        "Which part would you like to check?",
        "What could you ask someone about this word?",
        "How would you practise using this word?",
        "What could you listen for when you say the word?",
    ],
    "speaking": [
        "Try saying a few words aloud. Which part would you like to practise?",
        "How could you group your ideas before speaking?",
        "Where could you pause to help your listener?",
        "What could you say with just a few words?",
        "How could you check that your words sound clear?",
        "What question would help you plan what to say?",
        "How could you start in your own way?",
        "What would you like your listener to learn?",
        "Which word would you choose to begin?",
        "How could you connect two details as you speak?",
        "What could you listen for when you practise?",
        "Which small step would you like to try now?",
    ],
}
MATERIAL_RECOVERY = [
    "Read one small part slowly. What do you notice?",
    "Which word would you like to explore?",
    "What would you like help finding in this passage?",
    "Which part could you put in your own words?",
    "How could you look for a clue in the passage?",
    "Which detail would you like to examine?",
    "What could you underline to help you read?",
    "Which question could help you explore this passage?",
    "What could you compare in the passage?",
    "Which part would you like to read aloud?",
    "What would you like to check in the passage?",
    "Which small step would you like to try now?",
]


def recovery_questions(input):
    return MATERIAL_RECOVERY if input.get("material") else RECOVERY[input["state"]["goal"]["type"]]


def choose_recovery_question(input):
    for text in recovery_questions(input):
        if validate_message(text)["ok"] and detect_question_issue(input, text) is None:
            return text
    raise ValueError("恢复问题池不足，无法提供新的引导步骤")

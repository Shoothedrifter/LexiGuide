"""Classroom preparation only. No delivery, saved drafts, raw student work or external providers."""

from datetime import timedelta

from .access_policy import deny
from .assignments import _roster
from .extensions import eligible
from .learning_summary import hk_day, learner_summary

# These original mini-lessons make no inferences about an individual.
TEMPLATES = {
    "levels": (
        "Guided · Kai saw wet seats. He wiped one dry before sitting.\nIndependent · Seeing beads of rain on the empty seats, Kai reached into his bag for a cloth.\nAsk which detail explains his action.",
        "引導版 · Kai saw wet seats. He wiped one dry before sitting.\n獨立版 · Seeing beads of rain on the empty seats, Kai reached into his bag for a cloth.\n哪個細節解釋他的行動？",
    ),
    "worksheet": (
        "Read “At the bus stop, Lee folded a damp umbrella and shook water from his shoes.”\n1. Underline a clue about the weather.\n2. Explain it in your own words.\n3. Compare clues with a partner.",
        "閱讀 “At the bus stop, Lee folded a damp umbrella and shook water from his shoes.”\n一、畫出與天氣有關的線索。\n二、用自己的話說明。\n三、與同學比較。",
    ),
    "lesson": (
        "10-minute lesson · Finding evidence\n2 min — Read the title and predict.\n5 min — Reread in pairs and choose one supporting sentence.\n3 min — Explain why the sentence matters.",
        "十分鐘短課 · 尋找證據\n兩分鐘讀標題和預測。\n五分鐘結伴重讀，選一句支持想法的句子。\n三分鐘解釋選句原因。",
    ),
    "notice": (
        "This week we are practising finding evidence. At home, please choose a short paragraph together. Ask “Which words helped you decide?” Thank you.",
        "本週我們練習尋找證據。請與孩子一起選一小段文字，問問「邊幾個字幫你諗到㗎？」謝謝配合。",
    ),
}


def draft(pilot, db, actor, room, kind, lang):
    if "teacher" not in actor.roles:
        deny()
    now = pilot.now_ms()
    end = hk_day(now)
    start = end - timedelta(days=6)
    students = [who for who in _roster(db, actor, room, now) if eligible(pilot, db, who)]
    summaries = [learner_summary(db, who, now, start, end, class_id=room) for who in students]
    started = sum(s["started"] for s in summaries)
    done = sum(s["completed"] for s in summaries)
    zh = lang == "zh"
    facts = (
        f"近七天獲准的 {len(students)} 位學生共開始 {started} 項活動，其中完成 {done} 項。"
        if zh
        else f"Over the last seven days, {len(students)} authorised learners started {started} activities and completed {done} of them."
    )
    if kind == "facts":
        return {
            "draft": facts,
            "sources": [f"{room} · {start} – {end} · " + ("班級週報" if zh else "Class report")],
        }
    # No class statistics in material that a teacher might send to an individual family.
    return {"draft": TEMPLATES[kind][int(zh)], "sources": ["LexiGuide · evidence.v1 · " + kind]}

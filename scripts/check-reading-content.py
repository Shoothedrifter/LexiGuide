"""Run after the demo build with PYTHONPATH=backend and the output directory as argv[1]."""
import json
from pathlib import Path
import sys
from tempfile import TemporaryDirectory
from uuid import uuid4

from lexiguide.city_lesson import CHECK_QUESTION, CHECK_SENTENCES
from lexiguide.evidence_reading import ReadingStore, normalize_reason
from lexiguide.reading_lessons import LESSONS


def check_build(directory):
    assert (directory / "index.html").is_file() and (directory / "wade-demo.json").is_file()
    paths = [p for p in directory.rglob("*") if p.suffix in (".js", ".html", ".map", ".json")]
    assert any(p.suffix == ".js" for p in paths)
    source = "\n".join(p.read_text(encoding="utf-8").lower() for p in paths)
    questions = [q for lesson in LESSONS.values() for q in lesson.questions] + [CHECK_QUESTION]
    for q in questions:
        assert not any(r in source for r in q["reasons"]), "Marking example in public assets"
        assert not any(text.lower() in source for h in q["hints"] for text in h.values()), "Hint in public assets"
    return len(paths)


def check_pack(store, lesson):
    attempt = str(uuid4())
    view = store.open(attempt, lesson.pack)

    def act(action, value=""):
        nonlocal view
        view = store.submit(attempt, {"requestId": str(uuid4()), "version": view["version"],
                                      "action": action, "value": value})

    count = 0
    for index, question in enumerate(lesson.questions + ([CHECK_QUESTION] if lesson.has_check else [])):
        checking = index == len(lesson.questions)
        if checking:
            act("start-check")
            assert view["hintLimit"] == 0 and not view["hints"] and not view["offeredHint"]
            act("use-help")
        else:
            for kind in ("word", "question", "step"):
                act("clarify", kind)
                assert not view["hints"] and not view["offeredHint"]
        assert view["index"] == index
        sentence = next(s for s in (CHECK_SENTENCES if checking else lesson.sentences) if s["id"] in question["evidence"])
        hints = question["hints"]
        assert len(hints) == 4
        for taken in range(5):
            if taken:
                act("hint")
            assert view["hints"] == hints[:taken] and not view["picks"]
            data = json.dumps([view, store.report(view["report"])], ensure_ascii=False).lower()
            assert '"evidence":' not in data and '"reasons":' not in data
            assert not any(reason in data for reason in question["reasons"])
            assert not any(text.lower() in data for h in hints[taken:] for text in h.values())
        for hint in hints:
            assert normalize_reason(sentence["text"]) not in normalize_reason(hint["en"])
            assert sentence["id"] not in hint["en"]
        act("pick", sentence["id"])
        act("reason", question["reasons"][0])
        act("next")
        count += 1
    return count


if __name__ == "__main__":
    assets = check_build(Path(sys.argv[1]))
    with TemporaryDirectory() as folder:
        database = ReadingStore(folder, 30)
        database.initialize()
        questions = sum(check_pack(database, lesson) for lesson in LESSONS.values())
    print(json.dumps({"publicTextAssets": assets, "questions": questions, "hintSteps": questions * 4}))

"""Read the original public passages and private marking notes without changing v1 IDs."""
import json
from pathlib import Path

from .. import city_lesson as city
from ..city_lesson import words

# Docker and the Python wheel install the shared public passage beside this module.
seed_file = Path(__file__).parent / "seed-shelf.json"
if not seed_file.is_file():
    seed_file = Path(__file__).resolve().parents[3] / "shared" / "seed-shelf.json"
seed = json.loads(seed_file.read_text(encoding="utf-8"))
seed_questions = [
    {
        "id": "location", "skillId": "explicit-evidence",
        "ask": words("Which sentence tells you where to find the seed shelf?", "哪一句告訴你在哪裏找到種子架？"),
        "rephrase": words("Where can a visitor find the shelf?", "訪客可以在哪裏找到架子？"),
        "evidence": {"seed1"},
        "reasons": ["the shelf is outside their classroom", "outside their classroom tells us where it is",
                    "it is outside their classroom", "種子架在課室外面"],
        "hints": [words("Look for a place.", "找找表示地點的詞。"),
                  words("Read the first paragraph again.", "重讀第一段。"),
                  words("Which sentence puts the shelf next to a familiar place?", "哪一句說出種子架靠近哪個地方？"),
                  words("In another story, ‘beside the gate’ tells a visitor where to go. Find a place clue here.",
                        "在另一篇故事中，「在門旁」告訴訪客去哪裏。找找這裏的地點線索。")],
    }, {
        "id": "labels", "skillId": "inference",
        "ask": words("How could visitors tell the two kinds of seeds apart?", "訪客怎樣分辨兩種種子？"),
        "rephrase": words("How can someone see which kind of seed is which?", "怎樣看出哪一種是哪一種種子？"),
        "evidence": {"seed4"},
        "reasons": ["the labels show different plants", "tom drew different plants on the labels",
                    "the pictures show which seeds are inside", "標籤上畫了不同的植物"],
        "hints": [words("Look for something the visitors could see.", "找找訪客能看見的東西。"),
                  words("Read the second paragraph.", "重讀第二段。"),
                  words("Which action helps with the envelopes that look alike?", "哪個行動幫助大家分辨外表相似的信封？"),
                  words("A picture of an apple on a box can tell you what is inside. What did Tom do?",
                        "盒上的蘋果圖案能告訴你盒內有甚麼。Tom 做了甚麼？")],
    }, {
        "id": "notebook", "skillId": "explicit-evidence",
        "ask": words("Which sentence tells visitors how to ask for beans after the shelf runs out?", "哪一句告訴訪客豆種派完後要怎樣登記？"),
        "rephrase": words("What can visitors do to request beans when none are left?", "豆種派完了，訪客怎樣提出申請？"),
        "evidence": {"seed6"},
        "reasons": ["they can write their names in the notebook", "the notebook lets people ask for beans",
                    "people write their names to get beans", "他們可以在筆記簿上寫下名字"],
        "hints": [words("Look for an action a visitor can take.", "找找訪客可以做的事。"),
                  words("Read what happens after lunchtime.", "重讀午飯時間之後的部分。"),
                  words("Which sentence explains how a name gets onto the list?", "哪一句解釋名字怎樣加到名單上？"),
                  words("A sign-up sheet lets someone request a turn. What serves that purpose in this story?",
                        "登記表讓人報名輪候。故事裏甚麼東西有這個作用？")],
    },
]


def legacy_sources():
    return {
        city.PACK_ID: {
            "title": city.TITLE, "sentences": city.SENTENCES, "questions": city.QUESTIONS,
            "glosses": {
                "p1s1": {"term": "city", "meaning": "A large place where many people live and work.", "chinese": "城市"},
                "p2s2": {"term": "bench", "meaning": "A long seat for several people.", "chinese": "長椅"},
                "p4s1": {"term": "park", "meaning": "An open public space with plants or grass.", "chinese": "公園"},
            },
        },
        seed["pack"]: {
            "title": seed["title"], "sentences": seed["sentences"], "glosses": seed["glosses"],
            "questions": seed_questions,
        },
        "ferry.v1": {
            "title": city.CHECK_TITLE, "sentences": city.CHECK_SENTENCES, "glosses": {},
            "questions": [city.CHECK_QUESTION],
        },
    }

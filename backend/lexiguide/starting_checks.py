"""Original synthetic starting exercises, pending teaching review. Never use as a probe."""

SOURCE = "starting-check"
REVISION = "start.v1"


def copy(en, zh):
    return {"en": en, "zh": zh}


def item(text, en, zh, *options):
    return {"text": text, "question": copy(en, zh), "options": list(options)}


BUS = ("At noon the last bus left. Rosa decided to walk home. She put her jacket over her school bag "
       "when the rain began. At the corner she saw a small shop with a bright yellow sign. "
       "She waited under the sign until the rain stopped.")
PIER = ("On Saturday, our science club met at the pier before eight. Each pair borrowed a pair of binoculars "
        "and a notebook. Mei wanted to count the boats, but our list only had space for birds. At first we "
        "could see only a few white shapes on the rocks. Then a ferry sounded its horn. The shapes rose "
        "into the air. We counted twelve birds before they flew towards the island. Mei drew their long legs "
        "and pointed beaks beside the number in her notebook.")
CART = ("Our library used to be quiet at lunchtime. When the lift broke in September, the library team took "
        "a cart of books down to the playground twice a week. People who had never climbed the stairs to "
        "the library began to borrow books. The lift was fixed a month later. By then, the queue at the cart "
        "often reached the basketball court. The team kept making the trip. They put a small box on the "
        "cart so that readers could suggest which books to bring the following week.")
GARDEN = ("The rooftop garden was open to visitors for the first time in May. After the first weekend, the "
          "gardeners noticed that several young plants had been crushed. They put up a sign at the entrance "
          "asking people to stay on the paths. Nothing changed. One afternoon, Yan watched a family visit. "
          "A child stepped off the path to read the tiny labels beside the plants, and the adults followed. "
          "Yan moved the labels to the edge of each path and added large drawings. The next weekend brought "
          "twice as many visitors. On Monday, the gardeners found only one bent leaf.")

CHECKS = {
    "reading": [
        item(BUS, "Which sentence tells us what Rosa decided?", "哪一句說明 Rosa 的決定？",
             "At noon the last bus left.", "Rosa decided to walk home.", "She waited under the sign."),
        item(BUS, "When did the bus leave?", "巴士何時開出？", "At noon", "At night", "After the rain"),
        item(BUS, "Where did Rosa wait?", "Rosa 在哪裏等候？", "On the bus", "At home", "Under a shop sign"),
        item(BUS, "Why did she cover her bag?", "她為甚麼蓋住書包？",
             "To keep it dry", "To hide the sign", "To mark a seat"),
    ],
    "reading-long": [
        item(PIER, "What did the club set out to count?", "小組原本要數甚麼？", "Boats", "Birds", "Islands"),
        item(PIER, "What helped the students identify the white shapes?", "甚麼讓學生認出那些白色物體？",
             "The shapes flew away.", "The ferry stopped.", "Mei counted the boats."),
        item(CART, "Why did the team first bring books downstairs?", "圖書館團隊最初為甚麼把書推到樓下？",
             "Readers asked for a box.", "The playground closed.", "The lift had broken down."),
        item(CART, "What does the long queue suggest?", "長長的人龍說明甚麼？",
             "The lift was still broken.", "The cart attracted many readers.", "The library team needed fewer books."),
        item(GARDEN, "What does “crushed” most likely mean here?", "文中的「crushed」最可能指甚麼？",
             "Damaged by pressure", "Watered by hand", "Moved into the shade"),
        item(GARDEN, "Why did Yan’s change work better than the sign?", "為甚麼 Yan 的做法比告示更有效？",
             "It reduced visitor numbers.", "It kept children out.", "People could read labels from the path."),
    ],
    "words": [
        item("", "Which word means a path beside a road for people walking?", "哪個詞指路旁的人行道？",
             "Pavement", "Ticket", "Harbour"),
        item("Asha will return the book on Friday.", "What does “return” mean?", "「return」是甚麼意思？",
             "Read aloud", "Give back", "Take away"),
        item("The gate is narrow.", "Which word means the opposite of “narrow”?", "哪個詞和「narrow」意思相反？",
             "Tall", "Heavy", "Wide"),
        item("We checked the route on a map.", "What is a “route”?", "「route」是甚麼？",
             "A way to a place", "A kind of weather", "A shop window"),
        item("Lee paused before he spoke again.", "What did Lee do?", "Lee 做了甚麼？",
             "Spoke faster", "Stopped briefly", "Left the room"),
        item("The instructions were clear.", "Which phrase means “clear” here?", "這裏的「clear」是甚麼意思？",
             "Hard to find", "Made of glass", "Easy to understand"),
    ],
    "writing": [
        item("", "Introduce a place you know in one sentence.", "用一句英文介紹你熟悉的地方。"),
        item("", "Add a sentence about something you can see there.", "加一句，寫出你在那裏看見的東西。"),
        item("", "End with one sentence about how the place makes you feel.", "最後用一句話寫出這地方帶給你的感受。"),
    ],
    "speaking": [
        item("", "Describe the picture aloud. How much could you say?", "看圖說幾句英文。你能說多少？",
             copy("One word", "一個詞"), copy("A sentence", "一句話"), copy("Several connected sentences", "幾句連貫的話")),
    ],
}
# Only the server sees these provisional keys. They never affect levels or independent scores.
KEYS = {"reading": "baca", "reading-long": "bacbac", "words": "abcabc"}


def suggestion(activity, responses):
    if activity == "speaking":
        return {
            "a": copy("You named something. Try adding what it does.", "你說出了名稱。試試加上它的動作。"),
            "b": copy("You made a sentence. Add a second detail about the picture.", "你說了一句話。試試再說一個圖中細節。"),
            "c": copy("You linked several ideas. Try telling the scene as a short story.", "你連起了幾個意思。試試把畫面說成小故事。"),
        }[responses[0]]
    if activity == "writing":
        return copy("You wrote three sentences. Read them together and check the order.",
                    "你寫了三句。連起來讀一次，看看次序是否清楚。")
    key = KEYS[activity]
    if sum(actual == expected for actual, expected in zip(responses, key)) * 4 >= len(key) * 3:
        return (copy("You recognised most meanings. Try using the words in a short description.",
                     "你認出了大部分詞義。試試用這些詞作簡短描述。") if activity == "words" else
                copy("You found most clues. Try a story and explain one choice.",
                     "你找到了大部分線索。試讀一篇故事，再解釋一次選擇。"))
    return (copy("Some meanings were tricky. Try matching each word with a short example.",
                 "有些詞義不容易分辨。試試為每個詞配一句簡短例句。") if activity == "words" else
            copy("A few clues were hard to find. Try a short passage and underline one detail at a time.",
                 "有些線索較難找。試讀一小段，每次畫出一個細節。"))

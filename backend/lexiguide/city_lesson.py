"""Versioned demonstration lesson. Marking notes are never part of the student pack."""
from .catalog import TASKS

PACK_ID = "reading-01.v1"
TITLE = TASKS["reading"][0]["title"]
# Preserve dialogue as spoken, including the reporting clause in “New here?”
LINES = [
    ["Leo moved to a new city last month.", "At first, he felt lost.",
     "The streets were big.", "The people walked fast."],
    ["One day, Leo found a small park near his school.", "He sat on a bench and watched the birds.",
     "An old man sat next to him.", '"New here?" the man asked.'],
    ['"Yes," said Leo.', '"It is hard to make friends."', "The man smiled.",
     '"The park is a good place to start."'],
    ["Now Leo goes to the park every day.", "He is not afraid anymore."],
]
SENTENCES = [{"id": f"p{p}s{s}", "paragraph": p, "text": text}
             for p, lines in enumerate(LINES, 1) for s, text in enumerate(lines, 1)]
SENTENCE_IDS = {sentence["id"] for sentence in SENTENCES}


def words(en, zh):
    return {"en": en, "zh": zh}


QUESTIONS = [
    {
        "id": "friends", "ask": words("Which sentence gives Leo’s own words about a difficulty he faces?",
                                       "哪一句是 Leo 親口說出自己遇到的困難？"),
        "evidence": {"p3s2"}, "reasons": [
            "he finds it hard to make friends", "leo has trouble making friends",
            "he wants friends but does not know how to make them",
            "leo says making friends is hard", "他覺得很難交朋友", "他很難交到朋友"],
        "hints": [
            words("Look for a difficulty Leo describes in his own words.", "找找 Leo 親口說出的困難。"),
            words("Read paragraph 3, where Leo answers the man.", "重讀第三段，留意 Leo 的回應。"),
            words("Compare sentences 2 and 4 in paragraph 3. Who says each one?", "比較第三段的第 2 和第 4 句。各是誰說的？"),
            words('In another story, May says, “I cannot find my classroom.” Her words explain her difficulty. What do Leo’s words explain?',
                  '另一個故事中，May 說：「我找不到課室。」她的說話解釋了困難。Leo 的說話解釋了甚麼？')],
    },
    {
        "id": "routine", "ask": words("Which sentence shows something Leo now does regularly?",
                                       "哪一句顯示 Leo 現在經常做的事？"),
        "evidence": {"p4s1"}, "reasons": [
            "he goes to the park every day", "leo visits the park every day",
            "every day shows it is a routine", "he keeps going back to the park",
            "他每天都去公園", "每天表示他經常這樣做"],
        "hints": [
            words("Look for words about how often something happens.", "找找表示次數或頻率的詞語。"),
            words("Look at Leo’s life in paragraph 4.", "重讀第四段，想想 Leo 現在的生活。"),
            words("Compare the two sentences in paragraph 4. Which describes a repeated action?", "比較第四段的兩句。哪一句描述重複的行動？"),
            words('In another story, “Jo walks to the library on Fridays” shows a routine. Look for a similar time clue.',
                  '另一個故事中，「Jo 每逢星期五步行到圖書館」顯示習慣。試找相似的時間線索。')],
    },
    {
        "id": "feeling", "ask": words("Which sentence tells us how Leo feels at the end?",
                                       "哪一句直接說明 Leo 最後的心情？"),
        "evidence": {"p4s2"}, "reasons": [
            "the word anymore shows his fear has changed", "leo is no longer afraid", "he feels less afraid now",
            "he was afraid before but now he feels safe", "他現在不再害怕", "他已經沒有那麼害怕了"],
        "hints": [
            words("Look for a feeling and a word that shows change.", "找找心情詞，以及表示轉變的詞。"),
            words("Reread the final paragraph.", "重讀最後一段。"),
            words("Compare the two sentences in paragraph 4. Which names a feeling?", "比較第四段的兩句。哪一句說出心情？"),
            words('In a different story, “At last, Sam felt calm” tells us the final feeling. What words do that here?',
                  '另一個故事中，「Sam 最後平靜下來」交代了結尾的心情。這篇故事用了哪些字？')],
    },
]

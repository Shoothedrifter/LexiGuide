"""Built-in learning content shared by the HTTP layer and tutoring graph."""
TASKS = {
    "reading": [{
        "id": "reading-01", "type": "reading", "title": "A New City",
        "content": """Leo moved to a new city last month.
At first, he felt lost. The streets were big. The people walked fast.
One day, Leo found a small park near his school.
He sat on a bench and watched the birds.
An old man sat next to him. "New here?" the man asked.
"Yes," said Leo. "It is hard to make friends."
The man smiled. "The park is a good place to start."
Now Leo goes to the park every day. He is not afraid anymore.""",
        "opening": "Let's read this story together. Listen carefully. What do you think this passage is mainly about?",
    }],
    "writing": [{
        "id": "writing-01", "type": "writing", "title": "My Best Day",
        "content": "Write a short story about your best day this year. Where were you? What did you do? Who was with you?",
        "opening": "What is your best day this year? Tell me about it. Where were you?",
    }],
    "vocabulary": [{
        "id": "vocab-01", "type": "vocabulary", "title": "Feeling Words",
        "content": 'happy · sad · angry · tired · afraid · excited · nervous · proud\nThink about this word: "nervous".\nWhen do you feel nervous?',
        "opening": 'Look at the first word: "happy". Can you use it in a sentence?',
    }],
    "speaking": [{
        "id": "speaking-01", "type": "speaking", "title": "Talk About Your Family",
        "content": "Who is in your family? Tell me about one person. What is this person like?",
        "opening": "Who is in your family? You can speak or type.",
    }],
}

FALLBACKS = {
    "reading": {
        "standard": ["What clues can you find in the text?", "What makes you think that?"],
        "harder": ["Could another reader see this differently?", "What evidence supports your idea?"],
        "simpler": ["Which word gives a clue?", "What do you notice first?"],
    },
    "writing": {
        "standard": ["What would you like your reader to know?", "Which detail could you add?"],
        "harder": ["How could you make your idea clearer?", "What might your reader wonder next?"],
        "simpler": ["What happened first?", "Which detail matters to you?"],
    },
    "vocabulary": {
        "standard": ["What clues could help you explore this word?", "Where have you heard this word before?"],
        "harder": ["How might the context change your understanding?", "What other meaning could fit this context?"],
        "simpler": ["Which word would you explore?", "What clue can you find?"],
    },
    "speaking": {
        "standard": ["What would you like to share next?", "Which detail would help your listener?"],
        "harder": ["How could you explain your idea more clearly?", "What might your listener ask next?"],
        "simpler": ["What would you say first?", "Who would you describe?"],
    },
}


def choose_fallback(task_type, difficulty, previous=None, turn=0):
    pool = FALLBACKS.get(task_type, {}).get(difficulty)
    if not pool:
        raise ValueError("未知任务或难度，无法选择模板")
    start = abs(turn) % len(pool)
    return pool[start] if pool[start] != previous else next(text for text in pool if text != previous)

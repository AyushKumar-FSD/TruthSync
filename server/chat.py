import os

import httpx

from .engine import embed

SAMPLES = [
    ("How long do I have to request a refund?", "You can request a refund within 30 days."),
    ("How long does standard shipping take?", "Standard shipping takes 7 business days."),
    ("How long is the product warranty?", "The product warranty lasts 12 months."),
    ("What is the annual leave allowance?", "Employees receive 18 days of annual leave."),
    ("How long is the free trial?", "The free trial lasts 60 days."),
    ("Do you ship internationally?", "International shipping is available."),
    ("Do gift cards expire?", "Gift cards never expire."),
    ("How many days can employees work remotely?", "Employees can work remotely 2 days per week."),
]


def answer(question, external=False):
    if not external:
        score, text = max((float(embed(question) @ embed(q)), response) for q, response in SAMPLES)
        if score < 0.38:
            raise ValueError("No sample matches this question. Choose a topic or paste your own answer.")
        return text
    url = os.environ.get("TRUTHSYNC_CHAT_URL", "")
    if not url.startswith("https://") or not os.getenv("TRUTHSYNC_CHAT_MODEL"):
        raise ValueError("An external chat endpoint has not been configured.")
    headers = {}
    if os.getenv("TRUTHSYNC_CHAT_KEY"):
        headers["Authorization"] = "Bearer " + os.environ["TRUTHSYNC_CHAT_KEY"]
    try:
        response = httpx.post(
            url,
            headers=headers,
            timeout=30,
            json={
                "model": os.environ["TRUTHSYNC_CHAT_MODEL"],
                "messages": [{"role": "user", "content": question}],
            },
        )
        response.raise_for_status()
        text = response.json()["choices"][0]["message"]["content"]
        if isinstance(text, str) and 0 < len(text.strip()) <= 8000:
            return text.strip()
    except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError):
        pass
    raise ValueError("The chat endpoint failed or returned an unusable answer.")

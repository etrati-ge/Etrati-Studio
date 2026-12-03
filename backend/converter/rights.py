"""Whether a book is free to publish, from what's known about it.

The one rule known so far (Georgian copyright): a work is protected for its author's
life and 70 years after, so it's free from 1 January of the 71st year after the death
(died 1907: free from 1 January 1978). A translation is a work of its own, so the
translator's death counts the same way. What the lawyer hasn't ruled on yet (an
editor's own text in this edition, a work first published after its author's death)
comes out unclear, with the reason, for the person to decide.
"""

from datetime import date

YEARS_AFTER_DEATH = 70

# What a verdict can be; the column keeps "" until the questions are answered.
FREE, NOT_FREE, UNCLEAR = "free", "not_free", "unclear"

# The answers kept, and what each must be
YEARS = ("author_died", "translator_died", "translation_published")
CHOICES = ("translation", "editor_additions", "posthumous")
TEXTS = ("author_source", "translator_source", "note", "decision_note")
DECISIONS = (FREE, NOT_FREE)


def clean(answers) -> dict:
    """The answers as kept: years as whole years up to this one, yes/no as booleans
    (None while unanswered), text trimmed; anything else dropped."""
    if not isinstance(answers, dict):
        return {}
    kept = {}
    for key in YEARS:
        value = answers.get(key)
        try:
            year = int(str(value).strip()) if value not in (None, "") else None
        except ValueError:
            year = None
        kept[key] = year if year is not None and 0 < year <= date.today().year else None
    for key in CHOICES:
        value = answers.get(key)
        kept[key] = value if isinstance(value, bool) else None
    for key in TEXTS:
        value = answers.get(key)
        kept[key] = value.strip()[:2000] if isinstance(value, str) else ""
    kept["decision"] = answers.get("decision") if answers.get("decision") in DECISIONS else None
    return kept


def free_from(died: int) -> date:
    return date(died + YEARS_AFTER_DEATH + 1, 1, 1)


def verdict(answers: dict, today: date | None = None) -> dict:
    """{"verdict": free, not_free, unclear or "" (nothing answered yet), "free_from": the
    date it's free from or None, "reasons": why it's unclear, "decided": whether the
    person decided it}."""
    today = today or date.today()
    a = clean(answers)
    if not any(a[key] is not None for key in YEARS + CHOICES):
        return {"verdict": "", "free_from": None, "reasons": [], "decided": False}

    reasons = []
    dates = []
    if a["author_died"] is None:
        reasons.append("author_died")
    else:
        dates.append(free_from(a["author_died"]))
    if a["translation"] is None:
        reasons.append("translation")
    elif a["translation"]:
        if a["translator_died"] is None:
            reasons.append("translator_died")
        else:
            dates.append(free_from(a["translator_died"]))
    if a["editor_additions"] is not False:
        reasons.append("editor_additions" if a["editor_additions"] else "editor_unanswered")
    if a["posthumous"] is not False:
        reasons.append("posthumous" if a["posthumous"] else "posthumous_unanswered")

    when = max(dates) if dates else None
    # A date still to come settles it, whatever else is unclear.
    if when and when > today:
        return {"verdict": NOT_FREE, "free_from": when, "reasons": [], "decided": False}
    if reasons:
        if a["decision"]:
            return {"verdict": a["decision"], "free_from": when if a["decision"] == FREE else None, "reasons": reasons, "decided": True}
        return {"verdict": UNCLEAR, "free_from": None, "reasons": reasons, "decided": False}
    return {"verdict": FREE, "free_from": when, "reasons": [], "decided": False}

from datetime import date

from django.test import SimpleTestCase

from .rights import FREE, NOT_FREE, UNCLEAR, clean, verdict

TODAY = date(2026, 12, 2)
PLAIN = {"translation": False, "editor_additions": False, "posthumous": False}


def judge(**answers):
    return verdict({**PLAIN, **answers}, TODAY)


class RightsTests(SimpleTestCase):
    def test_nothing_answered_has_no_verdict(self):
        self.assertEqual(verdict({}, TODAY)["verdict"], "")

    def test_free_seventy_years_after_the_authors_death(self):
        result = judge(author_died=1907)
        self.assertEqual(result["verdict"], FREE)
        self.assertEqual(result["free_from"], date(1978, 1, 1))

    def test_not_free_until_the_first_of_january_after_seventy_years(self):
        self.assertEqual(judge(author_died=1955)["free_from"], date(2026, 1, 1))
        result = judge(author_died=1959)
        self.assertEqual(result["verdict"], NOT_FREE)
        self.assertEqual(result["free_from"], date(2030, 1, 1))

    def test_the_last_day_and_the_first(self):
        self.assertEqual(verdict({**PLAIN, "author_died": 1955}, date(2026, 1, 1))["verdict"], FREE)
        self.assertEqual(verdict({**PLAIN, "author_died": 1956}, date(2026, 12, 31))["verdict"], NOT_FREE)

    def test_a_translation_waits_for_its_translator_too(self):
        result = judge(author_died=1907, translation=True, translator_died=1960)
        self.assertEqual(result["verdict"], NOT_FREE)
        self.assertEqual(result["free_from"], date(2031, 1, 1))
        self.assertEqual(judge(author_died=1907, translation=True)["reasons"], ["translator_died"])

    def test_what_the_lawyer_hasnt_ruled_on_is_unclear(self):
        result = judge(author_died=1907, editor_additions=True, posthumous=True)
        self.assertEqual(result["verdict"], UNCLEAR)
        self.assertEqual(result["reasons"], ["editor_additions", "posthumous"])

    def test_an_unclear_book_can_be_decided_by_hand(self):
        result = judge(author_died=1907, posthumous=True, decision="free")
        self.assertEqual((result["verdict"], result["decided"]), (FREE, True))
        self.assertEqual(judge(author_died=1907, posthumous=True, decision="not_free")["verdict"], NOT_FREE)

    def test_a_date_to_come_is_not_free_whatever_was_decided(self):
        self.assertEqual(judge(author_died=1990, posthumous=True, decision="free")["verdict"], NOT_FREE)

    def test_answers_are_cleaned(self):
        kept = clean({"author_died": " 1907 ", "translator_died": "3000", "translation": "yes", "note": " x ", "decision": "maybe", "junk": 1})
        self.assertEqual(kept["author_died"], 1907)
        self.assertIsNone(kept["translator_died"])
        self.assertIsNone(kept["translation"])
        self.assertEqual(kept["note"], "x")
        self.assertIsNone(kept["decision"])
        self.assertNotIn("junk", kept)

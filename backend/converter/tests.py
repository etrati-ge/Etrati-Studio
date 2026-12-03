import shutil
import tempfile
from pathlib import Path
from unittest import mock
from urllib.parse import quote

import booksmith
import pymupdf
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from booksmith import Book, ConvertError

from . import engine, isolated
from .models import Conversion

MEDIA = tempfile.mkdtemp(prefix="etrati-studio-test-media-")

PARAGRAPH = (
    "It was a quiet evening in the village, and the lamps were being lit one by one "
    "along the narrow street that led down to the river and the old stone bridge."
)


def make_pdf(chapters=2) -> bytes:
    """A small book: each chapter on its own page, a heading and a few paragraphs."""
    doc = pymupdf.open()
    for number in range(1, chapters + 1):
        page = doc.new_page()
        page.insert_text((72, 90), f"Chapter {number}", fontsize=20)
        y = 140
        for _ in range(4):
            box = pymupdf.Rect(72, y, page.rect.width - 72, y + 80)
            page.insert_textbox(box, PARAGRAPH, fontsize=11)
            y += 90
    data = doc.tobytes()
    doc.close()
    return data


def cover_image(name="cover.png"):
    pixmap = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 60, 90), False)
    pixmap.clear_with(200)
    return SimpleUploadedFile(name, pixmap.tobytes("png"), "image/png")


def upload(name="book.pdf", data=None):
    return SimpleUploadedFile(name, make_pdf() if data is None else data, "application/pdf")


@override_settings(MEDIA_ROOT=MEDIA, CONVERTER_BACKGROUND=False)
class ConversionTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def test_upload_reads_the_book(self):
        response = self.client.post("/api/convert/", {"pdf": upload("My Book.pdf")})

        self.assertEqual(response.status_code, 201)
        data = response.json()
        self.assertEqual(data["status"], "ready")
        self.assertEqual(data["name"], "My Book")
        self.assertEqual(data["pages"], 2)
        self.assertEqual(data["steps"], 3)
        self.assertGreater(data["book"]["paragraphs"], 0)

        conversion = Conversion.objects.get(pk=data["id"])
        self.assertEqual(conversion.book["version"], 1)
        self.assertIsNone(conversion.book["cover"])
        self.assertEqual(conversion.book["metadata"]["publisher"], "ელექტრონული ბიბლიოთეკა „ეტრატი“")

    @override_settings(PUBLISHER=None)
    def test_a_new_book_may_start_without_a_publisher(self):
        data = self.client.post("/api/convert/", {"pdf": upload()}).json()

        self.assertIsNone(Conversion.objects.get(pk=data["id"]).book["metadata"]["publisher"])

    def test_a_new_book_starts_with_the_end_page_template(self):
        template = Path(MEDIA) / "end-page.txt"
        template.write_text("Proofread by ____.\n\nSet in Noto Serif Georgian.\n", encoding="utf-8")
        with override_settings(END_PAGE_TEMPLATE=template):
            data = self.client.post("/api/convert/", {"pdf": upload()}).json()

        colophon = Conversion.objects.get(pk=data["id"]).book["metadata"]["colophon"]
        self.assertEqual(colophon, "Proofread by ____.\n\nSet in Noto Serif Georgian.")

    def test_an_empty_or_missing_template_gives_no_end_page(self):
        empty = Path(MEDIA) / "empty-end-page.txt"
        empty.write_text("\n", encoding="utf-8")
        for template in (empty, Path(MEDIA) / "missing.txt"):
            with override_settings(END_PAGE_TEMPLATE=template):
                data = self.client.post("/api/convert/", {"pdf": upload()}).json()

            self.assertIsNone(Conversion.objects.get(pk=data["id"]).book["metadata"].get("colophon"))

    def test_a_book_that_cant_be_read_fails(self):
        with mock.patch("converter.isolated.read_book", side_effect=ConvertError("no text in this PDF")):
            data = self.client.post("/api/convert/", {"pdf": upload()}).json()

        self.assertEqual(data["status"], "failed")

    def test_detail_returns_the_conversion(self):
        created = self.client.post("/api/convert/", {"pdf": upload()}).json()

        response = self.client.get(f"/api/convert/{created['id']}")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["id"], created["id"])

    def test_unknown_conversion_is_404(self):
        response = self.client.get("/api/convert/00000000-0000-0000-0000-000000000000")
        self.assertEqual(response.status_code, 404)

    def test_a_books_pictures_are_kept(self):
        doc = pymupdf.open(stream=make_pdf(), filetype="pdf")
        image = pymupdf.Pixmap(pymupdf.csRGB, pymupdf.IRect(0, 0, 200, 100), False)
        doc[1].insert_image(pymupdf.Rect(150, 500, 450, 650), pixmap=image, keep_proportion=False)
        pk = self.client.post("/api/convert/", {"pdf": upload(data=doc.tobytes())}).json()["id"]

        blocks = Conversion.objects.get(pk=pk).book["blocks"]
        self.assertIn("picture", {block["type"] for block in blocks})

    def test_upload_needs_a_file(self):
        response = self.client.post("/api/convert/", {})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "no_file")

    def test_a_file_named_pdf_must_be_a_pdf(self):
        response = self.client.post("/api/convert/", {"pdf": upload(data=b"just some text")})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "not_pdf")

    def test_a_broken_pdf_is_refused(self):
        response = self.client.post("/api/convert/", {"pdf": upload(data=b"%PDF-1.7 and then nothing")})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "unreadable")

    @override_settings(MAX_PDF_SIZE_MB=0)
    def test_a_pdf_over_the_limit_is_refused(self):
        response = self.client.post("/api/convert/", {"pdf": upload()})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "too_big")

    @override_settings(MAX_PDF_PAGES=1)
    def test_a_pdf_with_too_many_pages_is_refused(self):
        response = self.client.post("/api/convert/", {"pdf": upload()})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "too_many_pages")

    def test_a_pdf_that_takes_too_long_fails_on_its_own(self):
        limits = {**engine.settings.CONVERTER_LIMITS, "read": {"memory_mb": 1536, "seconds": 0.001}}
        with override_settings(CONVERTER_LIMITS=limits):
            data = self.client.post("/api/convert/", {"pdf": upload()}).json()

        self.assertEqual(data["status"], "failed")
        self.assertEqual(Conversion.objects.get(pk=data["id"]).error, isolated.TOO_MUCH)

    def test_books_are_listed_without_their_data(self):
        first = self.client.post("/api/convert/", {"pdf": upload("First.pdf")}).json()
        second = self.client.post("/api/convert/", {"pdf": upload("Second.pdf")}).json()

        books = self.client.get("/api/convert/").json()["books"]

        self.assertEqual([b["id"] for b in books], [second["id"], first["id"]])
        self.assertEqual(books[0]["stage"], "rights")
        self.assertEqual(books[0]["title"], Conversion.objects.get(pk=second["id"]).book["metadata"]["title"])
        self.assertNotIn("book", books[0])

    def test_info_gives_the_installed_engine_version(self):
        self.assertEqual(self.client.get("/api/info").json(), {"engine": booksmith.__version__})

    def test_csrf_endpoint_sets_the_cookie(self):
        response = self.client.get("/api/csrf")
        self.assertIn("csrftoken", response.cookies)


@override_settings(MEDIA_ROOT=MEDIA, CONVERTER_BACKGROUND=False)
class EditorTests(TestCase):
    def setUp(self):
        self.id = self.client.post("/api/convert/", {"pdf": upload("My Book.pdf")}).json()["id"]

    def get_book(self):
        return self.client.get(f"/api/convert/{self.id}/book").json()["book"]

    def put_book(self, book):
        return self.client.put(f"/api/convert/{self.id}/book", book, content_type="application/json")

    def test_the_editor_gets_the_book(self):
        response = self.client.get(f"/api/convert/{self.id}/book")

        self.assertEqual(response.status_code, 200)
        data = response.json()
        self.assertEqual(data["name"], "My Book")
        self.assertEqual(data["pages"], 2)
        self.assertTrue(data["book"]["blocks"])

    def test_an_edit_is_saved(self):
        book = self.get_book()
        book["metadata"]["title"] = "A New Title"

        response = self.put_book(book)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["problems"], [])
        self.assertEqual(self.get_book()["metadata"]["title"], "A New Title")

    def test_the_details_are_saved_and_a_bad_year_is_a_problem(self):
        book = self.get_book()
        book["metadata"].update(translator="Niko", date="c. 1884")

        response = self.put_book(book)

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(response.json()["problems"]), 1)
        self.assertIn("date", response.json()["problems"][0])
        self.assertEqual(self.get_book()["metadata"]["translator"], "Niko")

    def add_picture(self, data="/9ggcGljdHVyZQ=="):
        """A picture block after the first block, as the server saved it."""
        conversion = Conversion.objects.get(pk=self.id)
        picture = {"type": "picture", "id": "p1", "page": 1, "role": "body", "include": True, "data": data, "width": 30, "height": 20}
        conversion.book["blocks"].insert(1, picture)
        conversion.save()

    def test_a_picture_saved_without_its_image_keeps_it(self):
        self.add_picture()
        book = self.get_book()
        book["blocks"][1]["data"] = ""
        book["blocks"][1]["include"] = False

        self.assertEqual(self.put_book(book).json()["problems"], [])
        picture = self.get_book()["blocks"][1]
        self.assertEqual((picture["data"], picture["include"]), ("/9ggcGljdHVyZQ==", False))

    def test_a_picture_from_the_browser_is_never_its_image(self):
        self.add_picture()
        book = self.get_book()
        book["blocks"][1]["data"] = "/9ggb3RoZXI="
        book["blocks"].insert(2, {**book["blocks"][1], "id": "p2"})

        problems = self.put_book(book).json()["problems"]

        self.assertEqual(self.get_book()["blocks"][1]["data"], "/9ggcGljdHVyZQ==")
        self.assertEqual(problems, ["block 'p2': a picture must be a JPEG image with its width and height"])

    def test_a_long_book_is_saved(self):
        book = self.get_book()
        # Over Django's 2.5 MB default, as a Georgian book of a few hundred pages is.
        book["blocks"][1]["text"] = "ტექსტი " * 200_000

        self.assertEqual(self.put_book(book).status_code, 200)

    def test_a_book_that_cant_be_written_says_why(self):
        book = self.get_book()
        for block in book["blocks"]:
            block["include"] = False

        problems = self.put_book(book).json()["problems"]

        self.assertTrue(any("nothing to write" in problem for problem in problems))
        self.assertEqual(self.client.get(f"/api/convert/{self.id}/epub").status_code, 400)

    def test_data_that_isnt_a_book_is_refused(self):
        response = self.put_book({"version": 1, "blocks": "nope"})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "bad_book")

        response = self.put_book([1, 2, 3])
        self.assertEqual(response.json()["error"], "bad_book")

    def test_the_epub_downloads_named_after_the_title(self):
        book = self.get_book()
        book["metadata"]["title"] = "Ünïcode Title"
        self.put_book(book)

        response = self.client.get(f"/api/convert/{self.id}/epub")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "application/epub+zip")
        self.assertIn("%C3%9Cn%C3%AFcode%20Title.epub", response["Content-Disposition"])
        self.assertEqual(response.content[:2], b"PK")

    def test_the_json_downloads_whole_even_with_problems(self):
        book = self.get_book()
        book["metadata"]["title"] = "ოთარაანთ ქვრივი"
        for block in book["blocks"]:
            block["include"] = False
        self.put_book(book)

        response = self.client.get(f"/api/convert/{self.id}/json")

        self.assertEqual(response.status_code, 200)
        self.assertIn(quote("ოთარაანთ ქვრივი.json"), response["Content-Disposition"])
        data = response.json()
        self.assertEqual(data["metadata"]["title"], "ოთარაანთ ქვრივი")
        self.assertEqual(Book.from_dict(data).metadata.title, "ოთარაანთ ქვრივი")

    def test_a_page_of_the_pdf_comes_as_an_image(self):
        response = self.client.get(f"/api/convert/{self.id}/pages/1.png?width=300")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Type"], "image/png")
        self.assertEqual(response.content[:4], b"\x89PNG")

    @override_settings(MAX_PAGE_PIXELS=300 * 300)
    def test_a_page_too_big_to_draw_comes_narrower(self):
        response = self.client.get(f"/api/convert/{self.id}/pages/1.png?width=1000")

        image = pymupdf.Pixmap(response.content)
        self.assertLess(image.width * image.height, 300 * 300)
        self.assertGreater(image.width, 200)

    def test_a_page_outside_the_pdf_is_404(self):
        response = self.client.get(f"/api/convert/{self.id}/pages/9.png")
        self.assertEqual(response.status_code, 404)

    def test_an_unreasonable_page_width_is_refused(self):
        response = self.client.get(f"/api/convert/{self.id}/pages/1.png?width=99999")
        self.assertEqual(response.status_code, 400)

    def test_a_book_still_being_read_cant_be_edited(self):
        Conversion.objects.filter(pk=self.id).update(status="reading")
        response = self.client.get(f"/api/convert/{self.id}/book")
        self.assertEqual(response.status_code, 409)

    def test_the_cover_can_be_replaced_and_goes_into_the_epub(self):
        response = self.client.post(f"/api/convert/{self.id}/cover", {"cover": cover_image()})

        self.assertEqual(response.status_code, 200)
        self.assertIn("cover.jpg", response.json()["cover_url"])
        conversion = Conversion.objects.get(pk=self.id)
        self.assertEqual(conversion.book["cover_source"], "cover from the given image")
        epub = self.client.get(f"/api/convert/{self.id}/epub").content
        self.assertIn(b"images/cover.jpg", epub)

    def test_saving_the_book_keeps_the_new_cover(self):
        old = self.get_book()
        self.client.post(f"/api/convert/{self.id}/cover", {"cover": cover_image()})

        self.put_book(old)  # an autosave from before the cover changed

        self.assertEqual(Conversion.objects.get(pk=self.id).book["cover_source"], "cover from the given image")

    def test_the_cover_can_be_removed(self):
        response = self.client.delete(f"/api/convert/{self.id}/cover")

        self.assertEqual(response.json(), {"cover_url": None})
        conversion = Conversion.objects.get(pk=self.id)
        self.assertFalse(conversion.cover)
        self.assertEqual(conversion.book["cover_source"], "no cover")
        self.assertNotIn(b"images/cover.jpg", self.client.get(f"/api/convert/{self.id}/epub").content)

    def test_a_cover_must_be_an_image(self):
        response = self.client.post(f"/api/convert/{self.id}/cover", {"cover": SimpleUploadedFile("c.png", b"not an image")})
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"], "not_image")

    def preview_url(self, block_id):
        return self.client.get(f"/api/convert/{self.id}/preview?block={block_id}").json()["url"]

    def test_each_block_previews_on_its_epub_page(self):
        blocks = self.get_book()["blocks"]
        headings = [block for block in blocks if block["type"] == "heading"]
        self.assertEqual(len(headings), 2)
        last_text = [block for block in blocks if block["type"] == "text"][-1]

        self.assertTrue(self.preview_url(headings[0]["id"]).endswith("/EPUB/text/section-0001.xhtml"))
        self.assertTrue(self.preview_url(last_text["id"]).endswith("/EPUB/text/section-0002.xhtml"))

    def test_a_left_out_block_previews_where_it_would_be(self):
        book = self.get_book()
        second = [index for index, block in enumerate(book["blocks"]) if block["type"] == "heading"][1]
        book["blocks"][second + 1]["include"] = False
        self.put_book(book)

        url = self.preview_url(book["blocks"][second + 1]["id"])

        self.assertTrue(url.endswith("section-0002.xhtml"))

    def test_the_preview_page_and_its_stylesheet_are_served(self):
        url = self.preview_url(self.get_book()["blocks"][0]["id"])

        page = self.client.get(url)
        style = self.client.get(url.replace("text/section-0001.xhtml", "style.css"))

        self.assertEqual(page.status_code, 200)
        self.assertEqual(page["Content-Type"], "application/xhtml+xml")
        self.assertIn(b"Chapter 1", page.content)
        self.assertEqual(page["X-Frame-Options"], "SAMEORIGIN")
        self.assertEqual(style["Content-Type"], "text/css")

    def test_the_preview_follows_the_edits(self):
        book = self.get_book()
        heading = next(block for block in book["blocks"] if block["type"] == "heading")
        url = self.preview_url(heading["id"])
        self.client.get(url)
        heading["label"] = "Renamed Chapter"
        self.put_book(book)

        self.assertIn(b"Renamed Chapter", self.client.get(url).content)

    def test_only_files_inside_the_epub_are_served(self):
        response = self.client.get(f"/api/convert/{self.id}/epub-files/../../settings.py")
        self.assertEqual(response.status_code, 404)
        response = self.client.get(f"/api/convert/{self.id}/epub-files/EPUB/nothing.xhtml")
        self.assertEqual(response.status_code, 404)


@override_settings(MEDIA_ROOT=MEDIA, CONVERTER_BACKGROUND=False)
class SavedBookTests(TestCase):
    def add(self, name="book.pdf"):
        return self.client.post("/api/convert/", {"pdf": upload(name)}).json()

    def free(self, book, **answers):
        """Answer the rights questions: by default, an author long dead and nothing else."""
        answers = {"author_died": 1900, "translation": False, "editor_additions": False, "posthumous": False, **answers}
        return self.client.put(f"/api/convert/{book['id']}/rights", answers, content_type="application/json").json()

    def number(self, book):
        conversion = Conversion.objects.get(pk=book["id"])
        conversion.give_number()
        return conversion

    def test_a_new_book_has_no_number_and_keeps_booksmiths_identifier(self):
        book = self.add()

        self.assertIsNone(book["number"])
        identifier = Conversion.objects.get(pk=book["id"]).book["metadata"]["identifier"]
        self.assertFalse(identifier.startswith("etrati-"))

    def test_numbers_are_given_in_order_once_and_become_the_identifier(self):
        first, second = self.number(self.add()), self.number(self.add())

        self.assertEqual(second.number, first.number + 1)
        self.assertEqual(second.book["metadata"]["identifier"], f"etrati-{second.number}")
        second.give_number()
        self.assertEqual(Conversion.objects.get(pk=second.pk).number, first.number + 1)

    def test_a_deleted_books_number_is_never_given_again(self):
        first = self.number(self.add())
        self.client.delete(f"/api/convert/{first.pk}")

        self.assertEqual(self.number(self.add()).number, first.number + 1)

    def test_deleting_a_book_removes_its_files(self):
        book = self.add()
        folder = Path(Conversion.objects.get(pk=book["id"]).pdf.path).parent

        self.client.delete(f"/api/convert/{book['id']}")

        self.assertFalse(folder.exists())
        self.assertEqual(self.client.get(f"/api/convert/{book['id']}").status_code, 404)

    def test_the_title_and_a_given_identifier_follow_every_save(self):
        book = self.add()
        url = f"/api/convert/{book['id']}/book"
        number = self.number(book).number
        data = self.client.get(url).json()["book"]
        data["metadata"].update(title="Renamed", identifier="urn:uuid:something-else")

        self.client.put(url, data, content_type="application/json")

        conversion = Conversion.objects.get(pk=book["id"])
        self.assertEqual(conversion.title, "Renamed")
        self.assertEqual(conversion.book["metadata"]["identifier"], f"etrati-{number}")

    def test_a_new_book_starts_with_its_rights(self):
        self.assertEqual(self.add()["stage"], "rights")

    def test_a_free_book_goes_on_to_editing_as_public_domain(self):
        book = self.add()

        data = self.free(book)

        self.assertEqual(data["verdict"]["verdict"], "free")
        self.assertEqual(data["verdict"]["free_from"], "1971-01-01")
        self.assertEqual(data["book"]["stage"], "editing")
        self.assertEqual(Conversion.objects.get(pk=book["id"]).book["metadata"]["rights"], "Public domain")

    def test_a_book_not_free_yet_stays_with_its_date_and_loses_public_domain(self):
        book = self.add()
        self.free(book)

        data = self.free(book, author_died=1990)

        self.assertEqual((data["verdict"]["verdict"], data["verdict"]["free_from"]), ("not_free", "2061-01-01"))
        self.assertEqual(data["book"]["stage"], "rights")
        self.assertIsNone(Conversion.objects.get(pk=book["id"]).book["metadata"]["rights"])
        self.assertEqual(self.client.get("/api/convert/").json()["books"][0]["free_from"], "2061-01-01")

    def test_the_answers_and_verdict_are_kept(self):
        book = self.add()
        self.free(book, author_source="National Library catalogue", posthumous=True)

        data = self.client.get(f"/api/convert/{book['id']}/rights").json()

        self.assertEqual(data["answers"]["author_source"], "National Library catalogue")
        self.assertEqual((data["verdict"]["verdict"], data["verdict"]["reasons"]), ("unclear", ["posthumous"]))

    def test_a_book_whose_date_has_come_is_judged_again(self):
        book = self.add()
        self.free(book, author_died=1990)
        Conversion.objects.filter(pk=book["id"]).update(rights_free_from="2000-01-01")

        with mock.patch("converter.rights.date") as fake:
            fake.today.return_value = __import__("datetime").date(2062, 1, 1)
            fake.side_effect = lambda *a, **k: __import__("datetime").date(*a, **k)
            books = self.client.get("/api/convert/").json()["books"]

        self.assertEqual((books[0]["rights"], books[0]["stage"]), ("free", "editing"))

    def test_answers_given_while_reading_are_kept(self):
        def read_book(path, limits, progress):
            pk = Conversion.objects.get().pk
            self.client.put(f"/api/convert/{pk}/rights", {"author_died": 1900}, content_type="application/json")
            return real_read(path, limits, progress)

        real_read = isolated.read_book
        with mock.patch("converter.isolated.read_book", side_effect=read_book):
            book = self.add()

        self.assertEqual(Conversion.objects.get(pk=book["id"]).rights["author_died"], 1900)

    def test_only_a_free_book_can_be_ready(self):
        book = self.add()
        response = self.client.post(f"/api/convert/{book['id']}/stage", {"stage": "ready"}, content_type="application/json")
        self.assertEqual((response.status_code, response.json()["error"]), (409, "rights"))

    def test_a_book_without_problems_can_be_marked_ready_and_back(self):
        book = self.add()
        self.free(book)
        url = f"/api/convert/{book['id']}/stage"

        response = self.client.post(url, {"stage": "ready"}, content_type="application/json")
        self.assertEqual(response.json()["stage"], "ready")
        response = self.client.post(url, {"stage": "editing"}, content_type="application/json")
        self.assertEqual(response.json()["stage"], "editing")

    def test_a_book_with_problems_cant_be_ready(self):
        book = self.add()
        self.free(book)
        conversion = Conversion.objects.get(pk=book["id"])
        conversion.book["metadata"]["date"] = "sometime"
        conversion.save()

        response = self.client.post(f"/api/convert/{book['id']}/stage", {"stage": "ready"}, content_type="application/json")

        self.assertEqual(response.status_code, 409)
        self.assertEqual(response.json()["error"], "problems")

    def test_only_the_stages_the_studio_can_reach_are_set(self):
        book = self.add()
        response = self.client.post(f"/api/convert/{book['id']}/stage", {"stage": "published"}, content_type="application/json")
        self.assertEqual(response.status_code, 400)

    def test_the_source_pdf_downloads(self):
        book = self.add("My Book.pdf")

        response = self.client.get(f"/api/convert/{book['id']}/pdf")

        self.assertEqual(response.status_code, 200)
        self.assertTrue(b"".join(response.streaming_content).startswith(b"%PDF"))
        self.assertIn("My%20Book.pdf", response["Content-Disposition"])


class IsolatedTests(TestCase):
    """Visitors' files are opened in a process of their own, which is stopped when it
    takes too much."""

    def test_the_answer_comes_back(self):
        self.assertEqual(isolated.count_pages(make_pdf(3), isolated.Limits(512, 30)), 3)

    def test_a_file_that_isnt_one_says_why(self):
        with self.assertRaises(ConvertError):
            isolated.cover(b"not an image", isolated.Limits(512, 30))

    def test_too_much_memory_is_stopped(self):
        with tempfile.NamedTemporaryFile(suffix=".pdf") as pdf:
            pdf.write(make_pdf())
            pdf.flush()
            with self.assertRaises(isolated.LimitError):
                isolated.render_page(pdf.name, 1, 3000, 10**8, isolated.Limits(1, 30))

    def test_too_much_time_is_stopped(self):
        with self.assertRaises(isolated.LimitError):
            isolated.count_pages(make_pdf(), isolated.Limits(512, 0.001))

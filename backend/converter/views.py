import json
import shutil
from datetime import date
from functools import wraps
from pathlib import Path
from urllib.parse import quote

from bookflow.responses import error
from django.http import FileResponse, HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404
from django.views.decorators.clickjacking import xframe_options_sameorigin
from django.views.decorators.http import require_GET, require_http_methods, require_POST
from booksmith import Book, ConvertError

from . import engine, rights
from .models import Conversion
from .uploads import MB, UploadError, check_pdf

MAX_COVER_MB = 10

# Widths the page preview may ask for, in pixels
PAGE_WIDTHS = range(100, 1601)


def _summary(book: dict) -> dict:
    """What the reading page shows once the book is found."""
    return {
        "title":    book["metadata"]["title"],
        "author":   book["metadata"]["author"],
        "language": book["metadata"]["language"],
        **engine.counts(book),
    }


def _row(c: Conversion) -> dict:
    """A book as the list of books shows it, without its data."""
    return {
        "id":         str(c.id),
        "number":     c.number,
        "stage":      c.stage,
        "title":      c.title,
        "author":     c.author,
        "name":       c.name,
        "size":       c.size,
        "pages":      c.pages,
        "status":     c.status,
        "step":       c.step,
        "steps":      len(engine.READING_STEPS),
        "error":      c.error,
        "rights":     c.rights_verdict,
        "free_from":  c.rights_free_from.isoformat() if c.rights_free_from else None,
        "cover_url":  c.cover.url if c.cover else None,
        "created_at": c.created_at.isoformat(),
        "updated_at": c.updated_at.isoformat(),
    }


def _serialize(c: Conversion) -> dict:
    return {**_row(c), "book": _summary(c.book) if c.book else None}


@require_http_methods(["GET", "POST"])
def conversions(request):
    """GET: every book, most recently changed first. POST: add a book from a PDF."""
    if request.method == "GET":
        _free_the_due()
        rows = Conversion.objects.defer("book")
        return JsonResponse({"books": [_row(c) for c in rows]})

    pdf = request.FILES.get("pdf")
    if not pdf:
        return error("no_file", "No PDF uploaded")
    try:
        pages = check_pdf(pdf)
    except UploadError as e:
        return error(e.code, str(e))

    conversion = Conversion.objects.create(
        pdf=pdf,
        name=Path(pdf.name).stem,
        size=pdf.size,
        pages=pages,
    )
    engine.start(conversion)
    conversion.refresh_from_db()

    return JsonResponse(_serialize(conversion), status=201)


@require_http_methods(["GET", "DELETE"])
def conversion_detail(request, pk):
    """GET: the book and how its reading is going. DELETE: delete it, PDF and all; an
    Etrati number it had is never given again."""
    conversion = get_object_or_404(Conversion, pk=pk)
    if request.method == "DELETE":
        if conversion.pdf:
            shutil.rmtree(Path(conversion.pdf.path).parent, ignore_errors=True)
        conversion.delete()
        return HttpResponse(status=204)
    return JsonResponse(_serialize(conversion))


def _free_the_due():
    """Books that weren't free yet and whose date has come are judged again."""
    for conversion in Conversion.objects.filter(rights_verdict=rights.NOT_FREE, rights_free_from__lte=date.today()):
        conversion.judge_rights()
        conversion.save()


@require_http_methods(["GET", "PUT"])
def book_rights(request, pk):
    """GET: the rights answers and their verdict. PUT: save new answers; the verdict
    they give, which moves the book on to editing once it's free."""
    conversion = get_object_or_404(Conversion, pk=pk)
    if request.method == "PUT":
        try:
            answers = json.loads(request.body)
        except ValueError:
            return error("bad_rights", "The answers aren't JSON")
        result = conversion.set_rights(answers)
        conversion.save()
    else:
        result = rights.verdict(conversion.rights)
    return JsonResponse({
        "answers":   rights.clean(conversion.rights),
        "verdict":   {**result, "free_from": result["free_from"].isoformat() if result["free_from"] else None},
        "book":      _row(conversion),
    })


# The stages the Studio moves a book between by hand; rights moves it on by itself
# (book_rights), and publishing comes with its own step.
SETTABLE_STAGES = {"editing", "ready"}


@require_POST
def stage(request, pk):
    """Move the book to another stage. Only a book that can be written is ready."""
    conversion = get_object_or_404(Conversion, pk=pk)
    try:
        new = json.loads(request.body).get("stage")
    except (ValueError, AttributeError):
        new = None
    if new not in SETTABLE_STAGES:
        return error("bad_stage", f"The stage must be one of {', '.join(sorted(SETTABLE_STAGES))}")
    if conversion.rights_verdict != rights.FREE:
        return error("rights", "The book isn't free to publish", status=409)
    if new == "ready":
        if conversion.status != "ready":
            return error("not_ready", "The book hasn't been read yet", status=409)
        if Book.from_dict(conversion.book).problems():
            return error("problems", "Fix the book's problems first", status=409)
    conversion.stage = new
    conversion.save(update_fields=["stage", "updated_at"])
    return JsonResponse(_row(conversion))


@require_GET
def pdf(request, pk):
    """The book's source PDF, to keep."""
    conversion = get_object_or_404(Conversion, pk=pk)
    response = FileResponse(conversion.pdf.open("rb"), content_type="application/pdf")
    response["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(conversion.name + '.pdf')}"
    return response


def _ready(view):
    """Passes the view the conversion once its book has been read; until then, 409."""
    @wraps(view)
    def wrapper(request, pk, **kwargs):
        conversion = get_object_or_404(Conversion, pk=pk)
        if conversion.status != "ready":
            return error("not_ready", "The book hasn't been read yet", status=409)
        return view(request, conversion, **kwargs)
    return wrapper


@require_http_methods(["GET", "PUT"])
@_ready
def book(request, conversion):
    """GET: the book to edit. PUT: save the edited book, and say what would keep it
    from being written."""
    if request.method == "GET":
        return JsonResponse({
            "book":      conversion.book,
            "number":    conversion.number,
            "stage":     conversion.stage,
            "name":      conversion.name,
            "pages":     conversion.pages,
            "cover_url": _cover_url(conversion),
        })

    try:
        data = json.loads(request.body)
    except ValueError:
        return error("bad_book", "The book isn't JSON")
    if not isinstance(data, dict):
        return error("bad_book", "The book must be an object")
    try:
        problems = engine.save_book(conversion, data)
    except ConvertError as e:
        return error("bad_book", str(e))
    return JsonResponse({"problems": problems})


@require_GET
def page(request, pk, number):
    """A page of the PDF as a PNG, for the editor's preview."""
    conversion = get_object_or_404(Conversion, pk=pk)
    try:
        width = int(request.GET.get("width", 700))
    except ValueError:
        width = 0
    if width not in PAGE_WIDTHS:
        return error("bad_width", f"Pages are {PAGE_WIDTHS.start} to {PAGE_WIDTHS.stop - 1} pixels wide")
    try:
        image = engine.page_image(conversion, number, width)
    except ConvertError as e:
        return error("no_page", str(e), status=404)
    response = HttpResponse(image, content_type="image/png")
    # A PDF's pages never change, so the browser can keep them.
    response["Cache-Control"] = "private, max-age=86400"
    return response


@require_GET
@_ready
def epub(request, conversion):
    """The edited book as an EPUB file."""
    try:
        data = engine.epub_of(conversion)
    except ConvertError as e:
        return error("problems", str(e))
    return _attachment(HttpResponse(data, content_type="application/epub+zip"), conversion, "epub")


@require_GET
@_ready
def book_json(request, conversion):
    """The whole book as booksmith's JSON, cover and pictures included, to keep. Offered
    even while the book has problems, since it's the work so far."""
    data = engine.book_of(conversion).to_dict()
    return _attachment(JsonResponse(data, json_dumps_params={"ensure_ascii": False}), conversion, "json")


def _attachment(response, conversion: Conversion, extension: str):
    """The response as a file to save, named after the book's title."""
    title = (conversion.book["metadata"].get("title") or conversion.name).strip() or "book"
    response["Content-Disposition"] = f"attachment; filename*=UTF-8''{quote(f'{title}.{extension}')}"
    return response


@require_http_methods(["POST", "DELETE"])
@_ready
def cover(request, conversion):
    """POST: replace the cover with an uploaded image. DELETE: remove the cover."""
    if request.method == "DELETE":
        engine.remove_cover(conversion)
        return JsonResponse({"cover_url": None})

    image = request.FILES.get("cover")
    if not image:
        return error("no_file", "No image uploaded")
    if image.size > MAX_COVER_MB * MB:
        return error("too_big", f"Covers up to {MAX_COVER_MB} MB only")
    try:
        engine.set_cover(conversion, image.read())
    except ConvertError:
        return error("not_image", "The file isn't an image")
    return JsonResponse({"cover_url": _cover_url(conversion)})


def _cover_url(conversion: Conversion) -> str | None:
    """The cover's address, new each time it changes, so the browser never shows an old
    one from its cache."""
    if not conversion.cover:
        return None
    return f"{conversion.cover.url}?v={int(conversion.updated_at.timestamp())}"


@require_GET
@_ready
def preview(request, conversion):
    """Where the EPUB preview of a block is: the address of the EPUB page it's on."""
    try:
        name = engine.preview_page(conversion, request.GET.get("block"))
        engine.preview_epub(conversion)
    except ConvertError as e:
        return error("problems", str(e), status=409)
    return JsonResponse({"url": f"/api/convert/{conversion.pk}/epub-files/{name}"})


# Shown in the editor's preview frame, which is on the same site.
@xframe_options_sameorigin
@require_GET
@_ready
def epub_file(request, conversion, name):
    """A file from inside the preview EPUB: a page, its stylesheet, fonts or cover."""
    try:
        data, content_type = engine.preview_file(conversion, name)
    except KeyError:
        return error("not_found", "No such file in the EPUB", status=404)
    except ConvertError as e:
        return error("problems", str(e), status=409)
    return HttpResponse(data, content_type=content_type)

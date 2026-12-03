from django.urls import path

from .views import (
    book, book_json, book_rights, conversion_detail, conversions, cover, epub, epub_file, page, pdf, preview, stage,
)

urlpatterns = [
    path("", conversions, name="conversions"),
    path("<uuid:pk>", conversion_detail, name="conversion-detail"),
    path("<uuid:pk>/stage", stage, name="conversion-stage"),
    path("<uuid:pk>/rights", book_rights, name="conversion-rights"),
    path("<uuid:pk>/pdf", pdf, name="conversion-pdf"),
    path("<uuid:pk>/book", book, name="conversion-book"),
    path("<uuid:pk>/pages/<int:number>.png", page, name="conversion-page"),
    path("<uuid:pk>/epub", epub, name="conversion-epub"),
    path("<uuid:pk>/json", book_json, name="conversion-json"),
    path("<uuid:pk>/cover", cover, name="conversion-cover"),
    path("<uuid:pk>/preview", preview, name="conversion-preview"),
    path("<uuid:pk>/epub-files/<path:name>", epub_file, name="conversion-epub-file"),
]

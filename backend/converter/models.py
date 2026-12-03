import uuid
from datetime import date

from django.db import models, transaction

from . import rights

# The one rights value Etrati-Web publishes
PUBLIC_DOMAIN = "Public domain"


def pdf_path(conversion, filename):
    return f"conversions/{conversion.id}/{filename}"


def cover_path(conversion, filename):
    return f"conversions/{conversion.id}/cover.jpg"


class Counter(models.Model):
    """The last Etrati number given out. Kept apart from the books, so a deleted book's
    number is never given again."""
    last = models.PositiveIntegerField(default=0)


def next_number() -> int:
    with transaction.atomic():
        counter, _ = Counter.objects.select_for_update().get_or_create(pk=1)
        counter.last += 1
        counter.save()
        return counter.last


class Conversion(models.Model):
    # The book's way to etrati.ge, in order (docs/architecture.md)
    STAGES = ["rights", "editing", "ready", "published"]

    STATUS_CHOICES = [
        ("reading", "Reading"),
        ("ready",   "Ready"),
        ("failed",  "Failed"),
    ]

    # Public id, so conversions can't be guessed by counting
    id     = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    # The book's Etrati number (#42): given when the book is sent to the books repo
    # (give_number), never changed or reused. None until then.
    number = models.PositiveIntegerField(unique=True, null=True, blank=True, editable=False)
    stage  = models.CharField(max_length=12, choices=[(s, s) for s in STAGES], default="rights")
    # The rights check: the answers and where they came from (rights.clean), and the
    # verdict they give, kept as columns to sort and filter by
    rights           = models.JSONField(default=dict, blank=True)
    rights_verdict   = models.CharField(max_length=10, blank=True)
    rights_free_from = models.DateField(null=True, blank=True)
    # Copied from the book data on every save, so the list of books needn't load it
    title  = models.CharField(max_length=500, blank=True)
    author = models.CharField(max_length=500, blank=True)

    pdf    = models.FileField(upload_to=pdf_path)
    name   = models.CharField(max_length=255, help_text="The PDF's file name, without .pdf")
    size   = models.PositiveBigIntegerField(help_text="In bytes")
    pages  = models.PositiveIntegerField()

    status = models.CharField(max_length=10, choices=STATUS_CHOICES, default="reading")
    # Which of booksmith's reading steps is running, from 0
    step   = models.PositiveSmallIntegerField(default=0)
    error  = models.TextField(blank=True)

    # The book as booksmith's Book.to_dict() gives it, without the cover image
    book   = models.JSONField(null=True, blank=True)
    cover  = models.FileField(upload_to=cover_path, blank=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-updated_at"]

    def __str__(self):
        number = f"#{self.number} " if self.number else ""
        return f"{number}{self.title or self.name} ({self.stage})"

    def give_number(self) -> None:
        """Give the book its Etrati number, once, as it goes to the books repo; its
        identifier becomes etrati-<number>."""
        if self.number is None:
            self.number = next_number()
            self.set_book(self.book)
            self.save()

    def set_rights(self, answers, today: date | None = None) -> dict:
        """Keep the rights answers and judge them; the verdict, as rights.verdict gives it."""
        self.rights = rights.clean(answers)
        return self.judge_rights(today)

    def judge_rights(self, today: date | None = None) -> dict:
        """Judge the kept answers again (a date to come may have come). A free book goes
        on to editing; one that isn't goes back to rights, and isn't ready."""
        result = rights.verdict(self.rights, today)
        self.rights_verdict = result["verdict"]
        self.rights_free_from = result["free_from"]
        if self.stage in ("rights", "editing", "ready"):
            if result["verdict"] != rights.FREE:
                self.stage = "rights"
            elif self.stage == "rights":
                self.stage = "editing"
        if self.book:
            self.set_book(self.book)
        return result

    def set_book(self, data: dict) -> None:
        """Keep `data` as the book, with its title and author copied to their columns, its
        rights following the rights check, and, once it has an Etrati number, its
        identifier set to etrati-<number>."""
        metadata = data["metadata"]
        if self.number:
            metadata["identifier"] = f"etrati-{self.number}"
        if self.rights_verdict == rights.FREE:
            metadata["rights"] = PUBLIC_DOMAIN
        elif metadata.get("rights") == PUBLIC_DOMAIN:
            metadata["rights"] = None
        self.title = (metadata.get("title") or "")[:500]
        self.author = (metadata.get("author") or "")[:500]
        self.book = data


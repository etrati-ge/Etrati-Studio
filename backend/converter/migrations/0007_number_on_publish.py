from django.db import migrations, models


def unnumber_unpublished(apps, schema_editor):
    """Etrati numbers are now given when a book goes to the books repo. Books not
    published yet give theirs back, with an identifier of their own until then, and the
    counter goes on from the highest number still held (none were published before)."""
    Conversion = apps.get_model("converter", "Conversion")
    Counter = apps.get_model("converter", "Counter")
    for conversion in Conversion.objects.exclude(stage="published").exclude(number=None):
        metadata = (conversion.book or {}).get("metadata")
        if metadata and str(metadata.get("identifier", "")).startswith("etrati-"):
            metadata["identifier"] = f"urn:uuid:{conversion.id}"
        conversion.number = None
        conversion.save()
    last = Conversion.objects.aggregate(last=models.Max("number"))["last"] or 0
    Counter.objects.update_or_create(pk=1, defaults={"last": last})


class Migration(migrations.Migration):

    dependencies = [
        ("converter", "0006_saved_books"),
    ]

    operations = [
        migrations.AlterField(
            model_name="conversion",
            name="number",
            field=models.PositiveIntegerField(blank=True, editable=False, null=True, unique=True),
        ),
        migrations.RunPython(unnumber_unpublished, migrations.RunPython.noop),
    ]

import converter.models
from django.db import migrations, models


def number_existing(apps, schema_editor):
    """Number the books already here by when they were added, and copy their title and
    author into their columns."""
    Conversion = apps.get_model("converter", "Conversion")
    for number, conversion in enumerate(Conversion.objects.order_by("created_at"), start=1):
        conversion.number = number
        metadata = (conversion.book or {}).get("metadata") or {}
        if metadata:
            metadata["identifier"] = f"etrati-{number}"
        conversion.title = (metadata.get("title") or "")[:500]
        conversion.author = (metadata.get("author") or "")[:500]
        conversion.save()


def start_counter(apps, schema_editor):
    """The counter goes on from the last number given. Set after the number column gets
    its default, which the table rebuild calls once and so would use up a number."""
    Conversion = apps.get_model("converter", "Conversion")
    Counter = apps.get_model("converter", "Counter")
    last = Conversion.objects.aggregate(last=models.Max("number"))["last"] or 0
    Counter.objects.update_or_create(pk=1, defaults={"last": last})


class Migration(migrations.Migration):

    dependencies = [
        ("converter", "0005_drop_total_and_keep"),
    ]

    operations = [
        migrations.CreateModel(
            name="Counter",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("last", models.PositiveIntegerField(default=0)),
            ],
        ),
        migrations.RemoveField(model_name="conversion", name="last_seen"),
        migrations.AddField(model_name="conversion", name="number", field=models.PositiveIntegerField(null=True, editable=False)),
        migrations.AddField(
            model_name="conversion",
            name="stage",
            field=models.CharField(
                choices=[(s, s) for s in ["sources", "rights", "converting", "proofreading", "ready", "published"]],
                default="converting",
                max_length=12,
            ),
        ),
        migrations.AddField(model_name="conversion", name="title", field=models.CharField(blank=True, max_length=500)),
        migrations.AddField(model_name="conversion", name="author", field=models.CharField(blank=True, max_length=500)),
        migrations.RunPython(number_existing, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="conversion",
            name="number",
            field=models.PositiveIntegerField(default=converter.models.next_number, editable=False, unique=True),
        ),
        migrations.RunPython(start_counter, migrations.RunPython.noop),
        migrations.AlterModelOptions(name="conversion", options={"ordering": ["-updated_at"]}),
    ]

from django.db import migrations, models


def to_new_stages(apps, schema_editor):
    """Converting and proofreading are one stage now, editing; sources is gone. Books
    whose rights were never checked go back to the rights check first."""
    Conversion = apps.get_model("converter", "Conversion")
    Conversion.objects.filter(stage__in=["sources", "rights", "converting", "proofreading"]).update(stage="rights")


class Migration(migrations.Migration):

    dependencies = [
        ("converter", "0007_number_on_publish"),
    ]

    operations = [
        migrations.AddField(model_name="conversion", name="rights", field=models.JSONField(blank=True, default=dict)),
        migrations.AddField(model_name="conversion", name="rights_verdict", field=models.CharField(blank=True, max_length=10)),
        migrations.AddField(model_name="conversion", name="rights_free_from", field=models.DateField(blank=True, null=True)),
        migrations.RunPython(to_new_stages, migrations.RunPython.noop),
        migrations.AlterField(
            model_name="conversion",
            name="stage",
            field=models.CharField(
                choices=[("rights", "rights"), ("editing", "editing"), ("ready", "ready"), ("published", "published")],
                default="rights",
                max_length=12,
            ),
        ),
    ]

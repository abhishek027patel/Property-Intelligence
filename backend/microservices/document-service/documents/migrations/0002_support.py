from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0001_initial")]

    operations = [
        migrations.CreateModel(
            name="SupportCase",
            fields=[
                ("id", models.CharField(max_length=20, primary_key=True, serialize=False)),
                ("customer_id", models.CharField(db_index=True, max_length=120)),
                ("kind", models.CharField(max_length=20)),
                ("status", models.CharField(max_length=30)),
                ("updated_at", models.CharField(max_length=40)),
                ("body", models.JSONField()),
            ],
        ),
        migrations.CreateModel(
            name="JobView",
            fields=[
                ("job_id", models.CharField(max_length=40, primary_key=True, serialize=False)),
                ("customer_id", models.CharField(blank=True, max_length=120, null=True)),
                ("property_id", models.CharField(max_length=40)),
                ("payment", models.CharField(max_length=20)),
                ("status", models.CharField(max_length=20)),
            ],
        ),
    ]

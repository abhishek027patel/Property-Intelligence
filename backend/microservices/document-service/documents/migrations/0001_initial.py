import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="Document",
            fields=[
                ("id", models.CharField(max_length=60, primary_key=True, serialize=False)),
                ("property_id", models.CharField(db_index=True, max_length=40)),
                ("type", models.CharField(max_length=80)),
                ("file_name", models.CharField(max_length=200)),
                ("content_type", models.CharField(max_length=60)),
                ("size_bytes", models.IntegerField()),
                ("sha256", models.CharField(max_length=64)),
                ("object_key", models.CharField(max_length=300)),
                ("stored", models.BooleanField(default=False)),
                ("status", models.CharField(default="UPLOADED", max_length=32)),
                ("document_date", models.DateField(blank=True, null=True)),
                ("uploaded_by", models.CharField(max_length=120)),
                ("uploaded_at", models.DateTimeField()),
                ("reviewer", models.CharField(blank=True, max_length=120, null=True)),
                ("notes", models.JSONField(default=list)),
            ],
            options={"ordering": ["uploaded_at"]},
        ),
        migrations.CreateModel(
            name="PropertyView",
            fields=[
                ("id", models.CharField(max_length=40, primary_key=True, serialize=False)),
                ("title", models.CharField(max_length=200)),
                ("location", models.CharField(max_length=200)),
                ("created_by", models.CharField(db_index=True, max_length=120)),
            ],
        ),
        migrations.CreateModel(
            name="OutboxEvent",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("event_id", models.UUIDField(default=uuid.uuid4, unique=True)),
                ("event_type", models.CharField(max_length=80)),
                ("aggregate_id", models.CharField(max_length=80)),
                ("payload", models.JSONField()),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("published_at", models.DateTimeField(blank=True, null=True)),
            ],
        ),
    ]

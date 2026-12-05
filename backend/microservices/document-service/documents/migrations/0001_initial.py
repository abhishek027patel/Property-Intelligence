import uuid

from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True

    dependencies = []

    operations = [
        migrations.CreateModel(
            name="Document",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("property_id", models.CharField(db_index=True, max_length=40)),
                ("type", models.CharField(max_length=120)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("UPLOADED", "Uploaded"),
                            ("EXTRACTED", "Extracted"),
                            ("SOURCE_CHECKED", "Source Checked"),
                            ("MATCHED", "Matched"),
                            ("PROFESSIONALLY_REVIEWED", "Professionally Reviewed"),
                            ("ISSUE_IDENTIFIED", "Issue Identified"),
                            ("INCOMPLETE", "Incomplete"),
                            ("EXPIRED", "Expired"),
                        ],
                        default="UPLOADED",
                        max_length=32,
                    ),
                ),
                ("source", models.CharField(max_length=80)),
                ("document_date", models.DateField(blank=True, null=True)),
                ("related_event", models.CharField(blank=True, default="", max_length=120)),
                ("extraction", models.CharField(default="Not started", max_length=20)),
                ("note", models.TextField(blank=True, default="")),
                ("object_key", models.CharField(blank=True, default="", max_length=300)),
                ("reviewed_by", models.CharField(blank=True, default="", max_length=120)),
                ("created_at", models.DateTimeField(auto_now_add=True)),
                ("updated_at", models.DateTimeField(auto_now=True)),
            ],
            options={"ordering": ["created_at"]},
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

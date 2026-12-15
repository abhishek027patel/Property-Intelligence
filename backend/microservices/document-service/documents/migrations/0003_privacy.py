from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0002_support")]

    operations = [
        migrations.CreateModel(
            name="ConsentRecord",
            fields=[
                ("id", models.CharField(max_length=60, primary_key=True, serialize=False)),
                ("customer_id", models.CharField(db_index=True, max_length=120)),
                ("recorded", models.DateTimeField(auto_now_add=True)),
                ("body", models.JSONField()),
            ],
        ),
        migrations.CreateModel(
            name="DeletionRequest",
            fields=[
                ("id", models.CharField(max_length=20, primary_key=True, serialize=False)),
                ("customer_id", models.CharField(db_index=True, max_length=120)),
                ("status", models.CharField(max_length=20)),
                ("body", models.JSONField()),
            ],
        ),
    ]

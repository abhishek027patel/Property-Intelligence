from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("documents", "0003_privacy")]

    operations = [
        migrations.CreateModel(
            name="PlatformSettingsRow",
            fields=[
                ("id", models.CharField(max_length=20, primary_key=True, serialize=False)),
                ("version", models.IntegerField()),
                ("body", models.JSONField()),
            ],
        ),
    ]

"""The partners' records have their own database (ADR-005: data is kept apart per area and per audience). Nothing joins the
two; a change that touches both is safe to run again (cleanup of a deleted account, a merge of two properties)."""

PARTNERS = "partners"


class PartnersRouter:
    def db_for_read(self, model, **hints):
        return PARTNERS if model._meta.app_label == PARTNERS else None

    db_for_write = db_for_read

    def allow_relation(self, obj1, obj2, **hints):
        return (obj1._meta.app_label == PARTNERS) == (obj2._meta.app_label == PARTNERS)

    def allow_migrate(self, db, app_label, **hints):
        return (db == PARTNERS) == (app_label == PARTNERS)

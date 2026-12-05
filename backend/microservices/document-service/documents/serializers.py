from rest_framework import serializers

from .models import Document, DocumentStatus


class DocumentSerializer(serializers.ModelSerializer):
    documentDate = serializers.DateField(source="document_date", allow_null=True, required=False)
    relatedEvent = serializers.CharField(source="related_event", required=False, allow_blank=True)
    propertyId = serializers.CharField(source="property_id")

    class Meta:
        model = Document
        fields = ["id", "propertyId", "type", "status", "source", "documentDate", "relatedEvent", "extraction", "note"]
        read_only_fields = ["id", "status", "extraction"]


class StatusChangeSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=DocumentStatus.choices)
    note = serializers.CharField(required=False, allow_blank=True, max_length=2000)
    reviewer = serializers.CharField(required=False, allow_blank=True, max_length=120)

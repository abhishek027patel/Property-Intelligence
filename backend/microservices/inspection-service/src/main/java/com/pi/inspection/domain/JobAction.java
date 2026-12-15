package com.pi.inspection.domain;

import com.fasterxml.jackson.annotation.JsonSubTypes;
import com.fasterxml.jackson.annotation.JsonTypeInfo;
import com.pi.inspection.domain.JobState.QaDecision;
import java.time.OffsetDateTime;

/** Workflow actions — same set and JSON shape as JobAction in the OpenAPI contract. */
@JsonTypeInfo(use = JsonTypeInfo.Id.NAME, property = "type")
@JsonSubTypes({
  @JsonSubTypes.Type(value = JobAction.Schedule.class, name = "SCHEDULE"),
  @JsonSubTypes.Type(value = JobAction.MarkPaid.class, name = "MARK_PAID"),
  @JsonSubTypes.Type(value = JobAction.Start.class, name = "START"),
  @JsonSubTypes.Type(value = JobAction.Submit.class, name = "SUBMIT"),
  @JsonSubTypes.Type(value = JobAction.BeginQa.class, name = "BEGIN_QA"),
  @JsonSubTypes.Type(value = JobAction.SetQa.class, name = "SET_QA"),
  @JsonSubTypes.Type(value = JobAction.Approve.class, name = "APPROVE"),
  @JsonSubTypes.Type(value = JobAction.ReturnToInspector.class, name = "RETURN_TO_INSPECTOR"),
  @JsonSubTypes.Type(value = JobAction.Deliver.class, name = "DELIVER"),
  @JsonSubTypes.Type(value = JobAction.Cancel.class, name = "CANCEL"),
  @JsonSubTypes.Type(value = JobAction.StartRefund.class, name = "START_REFUND"),
  @JsonSubTypes.Type(value = JobAction.MarkRefunded.class, name = "MARK_REFUNDED"),
})
public sealed interface JobAction {
  record Schedule(String inspectorId, OffsetDateTime scheduledAt) implements JobAction {}
  record MarkPaid() implements JobAction {}
  record Start() implements JobAction {}
  record Submit() implements JobAction {}
  record BeginQa() implements JobAction {}
  record SetQa(String findingId, QaDecision decision, String note) implements JobAction {}
  record Approve() implements JobAction {}
  record ReturnToInspector(String reason) implements JobAction {}
  record Deliver() implements JobAction {}
  record Cancel(String reason) implements JobAction {}
  record StartRefund(String reason) implements JobAction {}
  record MarkRefunded() implements JobAction {}

  /** The contract name of the action ("SCHEDULE", ...), as used by the permission table. */
  static String type(JobAction action) {
    return switch (action) {
      case Schedule s -> "SCHEDULE";
      case MarkPaid m -> "MARK_PAID";
      case Start s -> "START";
      case Submit s -> "SUBMIT";
      case BeginQa b -> "BEGIN_QA";
      case SetQa s -> "SET_QA";
      case Approve a -> "APPROVE";
      case ReturnToInspector r -> "RETURN_TO_INSPECTOR";
      case Deliver d -> "DELIVER";
      case Cancel c -> "CANCEL";
      case StartRefund s -> "START_REFUND";
      case MarkRefunded m -> "MARK_REFUNDED";
    };
  }
}

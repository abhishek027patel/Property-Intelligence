package com.pi.inspection.domain;

import com.pi.inspection.domain.JobState.PaymentStatus;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Locale;

/** What a payment record means for a booking (packages/domain/src/payments.ts). No part payments. */
public final class PaymentRules {
  private PaymentRules() {}

  /** Money that needs a decision; {@code amountInr} is what the customer should get back. */
  public record Review(OffsetDateTime at, String reason, int amountInr) {}

  public record Moved(boolean payment, int amountInr) {}

  public record Balance(int receivedInr, int refundedInr) {
    public int netInr() { return receivedInr - refundedInr; }
  }

  /** The parts of a job the rules read. */
  public record Paying(int priceInr, PaymentStatus payment, Review review) {
    public static Paying of(InspectionJob j) {
      return new Paying(j.getPriceInr(), j.getPayment(), j.getPaymentReview());
    }
  }

  /** Exact rupees with Indian grouping: staff send and return this amount, so it is never rounded. */
  public static String exactInr(int n) {
    return "₹" + java.text.NumberFormat.getIntegerInstance(Locale.forLanguageTag("en-IN")).format(n);
  }

  public static Balance balance(List<Moved> records) {
    return new Balance(records.stream().filter(Moved::payment).mapToInt(Moved::amountInr).sum(),
        records.stream().filter(r -> !r.payment()).mapToInt(Moved::amountInr).sum());
  }

  /** Still to pay for an unpaid booking; what must go back otherwise. 0: nothing of that kind to record. */
  public static int amountDue(boolean payment, Paying job, Balance b) {
    if (payment) return job.payment() == PaymentStatus.PENDING ? Math.max(0, job.priceInr() - b.netInr()) : 0;
    // A booking marked paid before records were kept has none: its price is what was paid.
    if (job.payment() == PaymentStatus.REFUND_PENDING) return b.netInr() > 0 ? b.netInr() : job.priceInr();
    return job.review() == null ? 0 : job.review().amountInr();
  }

  /** Why staff cannot record this amount, or null. A smaller refund needs its reason in the note. */
  public static String amountProblem(boolean payment, int amountInr, String note, Paying job, Balance b) {
    int due = amountDue(payment, job, b);
    if (due == 0) return null; // the workflow says why nothing can be recorded
    if (payment) return amountInr == due ? null : "Record the full amount, " + exactInr(due) + ". Part payments are not taken.";
    if (amountInr > due) return "At most " + exactInr(due) + " can go back to the customer.";
    return amountInr < due && note.isBlank() ? "The customer is due " + exactInr(due) + ". Say in the note why less goes back." : null;
  }

  /** Whether the records agree with the booking's payment status. */
  public static boolean matchesRecords(Paying job, Balance b) {
    if (job.review() != null) return false;
    return switch (job.payment()) {
      case PENDING -> b.netInr() == 0;
      case PAID -> b.netInr() == job.priceInr();
      case REFUND_PENDING -> b.netInr() > 0;
      case REFUNDED -> b.refundedInr() > 0 && b.netInr() >= 0;
    };
  }
}

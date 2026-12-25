package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.pi.inspection.api.ApiProblem;
import com.pi.inspection.api.JobService;
import com.pi.inspection.domain.InspectionJob;
import com.pi.inspection.domain.InspectionJobRepository;
import com.pi.inspection.domain.JobAction;
import com.pi.inspection.domain.JobState.JobStatus;
import com.pi.inspection.domain.JobState.PaymentStatus;
import com.pi.inspection.payments.OnlinePaymentController;
import com.pi.inspection.payments.PaymentEvents;
import com.pi.inspection.payments.PaymentGateway;
import com.pi.inspection.payments.PaymentRecord;
import com.pi.inspection.payments.PaymentRecordRepository;
import com.pi.inspection.payments.PaymentsController;
import com.pi.inspection.payments.RazorpayGateway;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** Payments beside the job they change (SSOT 140.4): the same rules and webhook handling as the monolith. */
class PaymentsTest {
  private static final String SECRET = "whsec_test";
  private final InspectionJobRepository jobs = mock(InspectionJobRepository.class);
  private final JobService jobService = mock(JobService.class);
  private final PaymentRecordRepository payments = mock(PaymentRecordRepository.class);
  private final PaymentEvents events = mock(PaymentEvents.class);
  private final RazorpayGateway razorpay = new RazorpayGateway("rzp_key", "rzp_secret", SECRET, null, HttpClient.newHttpClient(), new ObjectMapper());
  private final PaymentsController staff = new PaymentsController(payments, jobs, jobService, events);
  private final OnlinePaymentController online = new OnlinePaymentController(razorpay, jobs, jobService, payments, events, "http://app.test");
  private final Map<String, PaymentRecord> stored = new LinkedHashMap<>();
  private InspectionJob job;

  private static MockHttpServletRequest as(String id, String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    r.addHeader("X-Actor-Id", id);
    r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private static String sign(String body) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(SECRET.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    return HexFormat.of().formatHex(mac.doFinal(body.getBytes(StandardCharsets.UTF_8)));
  }

  private static String paid(String linkId, int paise) {
    return "{\"event\":\"payment_link.paid\",\"payload\":{\"payment_link\":{\"entity\":{\"id\":\"" + linkId
        + "\",\"reference_id\":\"JOB-1\",\"amount_paid\":" + paise + "}},\"payment\":{\"entity\":{\"id\":\"pay_9\",\"method\":\"upi\"}}}}";
  }

  private static String outcome(Runnable call) {
    try {
      call.run();
      return "ok";
    } catch (ApiProblem e) {
      return e.status().value() + " " + e.code();
    } catch (ResponseStatusException e) {
      return String.valueOf(e.getStatusCode().value());
    }
  }

  @BeforeEach
  void setUp() {
    job = mock(InspectionJob.class);
    when(job.getId()).thenReturn("JOB-1");
    when(job.getPriceInr()).thenReturn(14900);
    when(job.getPayment()).thenReturn(PaymentStatus.PENDING);
    when(job.getStatus()).thenReturn(JobStatus.REQUESTED);
    when(job.getCustomerId()).thenReturn("alice");
    when(job.getPaymentLink()).thenReturn(Map.of("id", "plink_1", "url", "https://rzp.io/x"));
    when(jobs.findById("JOB-1")).thenReturn(Optional.of(job));
    when(payments.save(any())).thenAnswer(i -> {
      PaymentRecord r = i.getArgument(0);
      stored.put(r.getId(), r);
      return r;
    });
    when(payments.findById(anyString())).thenAnswer(i -> Optional.ofNullable(stored.get(i.<String>getArgument(0))));
    when(payments.findByJobIdOrderByRecordedAtDesc("JOB-1")).thenAnswer(i -> List.copyOf(stored.values()));
    when(jobService.apply(anyString(), any(), anyString())).thenReturn(job);
    when(jobs.save(any())).thenAnswer(i -> i.getArgument(0));
  }

  private static PaymentsController.RecordRequest record(String kind, int amount, String reference, String note) {
    return new PaymentsController.RecordRequest("JOB-1", kind, amount, "UPI", reference, note);
  }

  @Test
  void eachKindNeedsItsOwnPermissionAndPaymentsAreInFull() {
    assertThat(outcome(() -> staff.record(record("REFUND", 14900, "UTR123", ""), as("q1", "qa")))).isEqualTo("403");
    assertThat(outcome(() -> staff.record(record("PAYMENT", 20000, "UTR123", ""), as("o1", "operations")))).isEqualTo("422 wrong-amount");
    assertThat(outcome(() -> staff.record(record("PAYMENT", 4000, "UTR123", ""), as("o1", "operations")))).isEqualTo("422 wrong-amount");
    verify(jobService, never()).apply(anyString(), any(), anyString());

    assertThat(outcome(() -> staff.record(record("PAYMENT", 14900, "UTR123", ""), as("o1", "operations")))).isEqualTo("ok");
    verify(jobService).apply(eq("JOB-1"), any(JobAction.MarkPaid.class), eq("o1"));
    verify(events).recorded(any());
    // The same reference again is the same money, however it is typed.
    when(job.getPayment()).thenReturn(PaymentStatus.PAID);
    assertThat(outcome(() -> staff.record(record("PAYMENT", 14900, " utr123 ", ""), as("o1", "operations")))).isEqualTo("409 conflict");
    assertThat(stored).hasSize(1);
  }

  @Test
  void aSmallerRefundNeedsItsReasonAndNeverMoreThanIsDue() {
    staff.record(record("PAYMENT", 14900, "UTR123", ""), as("o1", "operations"));
    when(job.getPayment()).thenReturn(PaymentStatus.REFUND_PENDING);
    assertThat(outcome(() -> staff.record(record("REFUND", 15000, "R-1", ""), as("o1", "operations")))).isEqualTo("422 wrong-amount");
    assertThat(outcome(() -> staff.record(record("REFUND", 10000, "R-1", " "), as("o1", "operations")))).isEqualTo("422 wrong-amount");
    assertThat(outcome(() -> staff.record(record("REFUND", 10000, "R-1", "Visit fee kept"), as("o1", "operations")))).isEqualTo("ok");
  }

  @Test
  void theWebhookNeedsAValidSignatureAndKeepsMoneyThatDoesNotFit() throws Exception {
    String body = paid("plink_1", 1490000);
    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), "bad").getStatusCode().value()).isEqualTo(401);
    assertThat(stored).isEmpty();

    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), sign(body)).getBody()).containsEntry("status", "recorded");
    verify(jobService).apply(eq("JOB-1"), any(JobAction.MarkPaid.class), eq("razorpay-webhook"));
    when(job.getPayment()).thenReturn(PaymentStatus.PAID);
    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), sign(body)).getBody()).containsEntry("status", "already-recorded");
    assertThat(stored).hasSize(1);

    // Paid again through an older link: kept, and shown to operations with what must go back.
    String twice = body.replace("pay_9", "pay_10").replace("plink_1", "plink_0");
    assertThat(online.webhook(twice.getBytes(StandardCharsets.UTF_8), sign(twice)).getBody()).containsEntry("status", "needs-review");
    verify(job).setPaymentReview(argThat(r -> r != null && r.amountInr() == 14900 && r.reason().equals("The customer paid twice.")));
  }

  @Test
  void tooLittleMoneyDoesNotPayTheBooking() throws Exception {
    String little = paid("plink_1", 10000);
    assertThat(online.webhook(little.getBytes(StandardCharsets.UTF_8), sign(little)).getBody()).containsEntry("status", "needs-review");
    verify(jobService, never()).apply(anyString(), any(), anyString());
  }

  @Test
  void onlyTheCustomerWhoBookedGetsALinkAndAnExistingOneIsReused() {
    assertThat(outcome(() -> online.paymentLink("JOB-1", as("bob", "customer")))).isEqualTo("404 not-found");
    assertThat(online.paymentLink("JOB-1", as("alice", "customer")).getBody()).containsEntry("url", "https://rzp.io/x");
    when(job.getPayment()).thenReturn(PaymentStatus.PAID);
    assertThat(outcome(() -> online.paymentLink("JOB-1", as("alice", "customer")))).isEqualTo("409 conflict");
  }

  @Test
  void withoutAProviderThereAreNoLinksAndNoWebhook() {
    PaymentGateway none = new PaymentGateway.NotConfigured();
    assertThat(none.verifyWebhook(new byte[0], "x")).isFalse();
    assertThat(razorpay.parseWebhook("{\"event\":\"payment.failed\"}".getBytes(StandardCharsets.UTF_8))).isNull();
  }
}

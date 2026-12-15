package com.pi.inspection;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.fasterxml.jackson.databind.ObjectMapper;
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
import com.pi.inspection.payments.PaymentRecordRepository;
import com.pi.inspection.payments.PaymentsController;
import com.pi.inspection.payments.RazorpayGateway;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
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
    when(payments.save(any())).thenAnswer(i -> i.getArgument(0));
  }

  @Test
  void eachKindNeedsItsOwnPermissionAndNoMoreThanThePrice() {
    var refund = new PaymentsController.RecordRequest("JOB-1", "REFUND", 14900, "UPI", "UTR123", "");
    assertThat(outcome(() -> staff.record(refund, as("o1", "operations")))).isEqualTo("403 forbidden");
    var tooMuch = new PaymentsController.RecordRequest("JOB-1", "PAYMENT", 20000, "UPI", "UTR123", "");
    assertThat(outcome(() -> staff.record(tooMuch, as("o1", "operations")))).isEqualTo("422 amount-too-high");
    verify(jobService, never()).apply(anyString(), any(), anyString());

    var ok = new PaymentsController.RecordRequest("JOB-1", "PAYMENT", 14900, "UPI", "UTR123", "");
    assertThat(outcome(() -> staff.record(ok, as("o1", "operations")))).isEqualTo("ok");
    verify(jobService).apply(eq("JOB-1"), any(JobAction.MarkPaid.class), eq("o1"));
    verify(events).recorded(any());
  }

  @Test
  void theWebhookNeedsAValidSignatureAndTheJobsOwnLink() throws Exception {
    String body = paid("plink_1", 1490000);
    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), "bad").getStatusCode().value()).isEqualTo(401);
    assertThat(online.webhook(paid("plink_other", 1490000).getBytes(StandardCharsets.UTF_8), sign(paid("plink_other", 1490000)))
        .getBody()).containsEntry("status", "ignored");
    assertThat(online.webhook(paid("plink_1", 100).getBytes(StandardCharsets.UTF_8), sign(paid("plink_1", 100)))
        .getBody()).containsEntry("status", "needs-review");
    verify(jobService, never()).apply(anyString(), any(), anyString());

    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), sign(body)).getBody()).containsEntry("status", "recorded");
    verify(jobService).apply(eq("JOB-1"), any(JobAction.MarkPaid.class), eq("Payment gateway"));
    when(job.getPayment()).thenReturn(PaymentStatus.PAID);
    assertThat(online.webhook(body.getBytes(StandardCharsets.UTF_8), sign(body)).getBody()).containsEntry("status", "already-recorded");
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

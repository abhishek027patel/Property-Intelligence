package com.pi.inspection.payments;

import com.pi.inspection.domain.InspectionJob;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** Closing a payment link that must not be used any more: the booking was cancelled, or is paid another way. */
@Component
public class PaymentLinks {
  private static final Logger log = LoggerFactory.getLogger(PaymentLinks.class);
  private final PaymentGateway gateway;

  public PaymentLinks(PaymentGateway gateway) {
    this.gateway = gateway;
  }

  public void close(InspectionJob job) {
    Map<String, Object> link = job == null ? null : job.getPaymentLink();
    if (link != null) close(job.getId(), (String) link.get("id"));
  }

  /** Best effort: a link that stays open is still safe, because a payment on it is recorded and refunded. */
  public void close(String jobId, String linkId) {
    try {
      gateway.cancelPaymentLink(linkId);
    } catch (PaymentGateway.GatewayError e) {
      log.warn("payment link of job {} not cancelled: {}", jobId, e.getMessage());
    }
  }
}

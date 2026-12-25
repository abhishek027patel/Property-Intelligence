package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.pi.property.api.PrivacyController;
import com.pi.property.domain.Property;
import com.pi.property.domain.PropertyRepository;
import com.pi.property.passport.PassportService;
import com.pi.property.security.InternalToken;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.web.server.ResponseStatusException;

/** Account deletion (SSOT 59): properties stay, because they describe the building, but lose the link to the customer. */
class PrivacyTest {
  private final PropertyRepository properties = mock(PropertyRepository.class);

  private final PassportService passport = mock(PassportService.class);

  private Property property() {
    return new Property("P1", "2 BHK Apartment", "Apartment", "Indore", "MANUAL", "manual", "BUYING", "2", "1100 sq ft", "cust-1",
        OffsetDateTime.parse("2026-01-10T09:00:00+05:30"), null);
  }

  @Test
  void onlyInternalCallersWithTheToken() {
    assertThatThrownBy(() -> new PrivacyController(properties, passport, mock(com.pi.property.decision.DecisionService.class), new InternalToken("")).export("cust-1", "x"))
        .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(503));
    assertThatThrownBy(() -> new PrivacyController(properties, passport, mock(com.pi.property.decision.DecisionService.class), new InternalToken("secret")).export("cust-1", null))
        .isInstanceOfSatisfying(ResponseStatusException.class, e -> assertThat(e.getStatusCode().value()).isEqualTo(403));
  }

  @Test
  void eraseUnlinksTheCustomerAndIsSafeToRepeat() {
    Property p = property();
    PrivacyController controller = new PrivacyController(properties, passport, mock(com.pi.property.decision.DecisionService.class), new InternalToken("secret"));
    when(properties.findByCreatedByOrderByCreatedAtAsc("cust-1")).thenReturn(List.of(p));
    assertThat(controller.export("cust-1", "secret")).containsEntry("propertyIds", List.of("P1"));
    Map<String, Object> result = controller.erase("cust-1", new PrivacyController.EraseRequest("DEL-ABCDEF12"), "secret");
    assertThat(result).containsEntry("propertiesUnlinked", 1);
    assertThat(p.getCreatedBy()).isEqualTo("deleted:DEL-ABCDEF12");
    assertThat(p.getCreatedByName()).isNull();
    verify(passport).erase("cust-1", "deleted:DEL-ABCDEF12");
    when(properties.findByCreatedByOrderByCreatedAtAsc("cust-1")).thenReturn(List.of());
    assertThat(controller.erase("cust-1", new PrivacyController.EraseRequest("DEL-ABCDEF12"), "secret")).containsEntry("propertiesUnlinked", 0);
  }
}

package com.pi.property;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import tools.jackson.databind.ObjectMapper;
import com.pi.property.api.CustomerViews;
import com.pi.property.api.PropertyController;
import com.pi.property.api.PropertyService;
import com.pi.property.domain.Property;
import com.pi.property.readmodel.InspectionEventsListener;
import com.pi.property.readmodel.JobView;
import com.pi.property.readmodel.JobViewRepository;
import com.pi.property.readmodel.Workspace;
import com.pi.property.security.Actor;
import java.time.OffsetDateTime;
import java.util.Optional;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.web.server.ResponseStatusException;

/** Who may see what: the same rules as the monolith's canSeeProperty and its API tests. */
class AccessTest {
  private static final OffsetDateTime T = OffsetDateTime.parse("2026-01-10T09:00:00+05:30");
  private final PropertyService service = mock(PropertyService.class);
  private final PropertyController controller = new PropertyController(service, mock(com.pi.property.decision.DecisionService.class));

  private static MockHttpServletRequest as(String id, String roles) {
    MockHttpServletRequest r = new MockHttpServletRequest();
    if (id != null) r.addHeader("X-Actor-Id", id);
    if (roles != null) r.addHeader("X-Actor-Role", roles);
    return r;
  }

  private static Property ownedBy(String owner) {
    return new Property("PI-IND-2026-000001", "2 BHK Apartment", "Apartment", "Indore", "Flat 1, Test Residency", "address",
        "Considering purchase", "2", null, owner, T, T);
  }

  private static int status(Runnable call) {
    try {
      call.run();
      return 200;
    } catch (ResponseStatusException e) {
      return e.getStatusCode().value();
    } catch (com.pi.property.api.ApiProblem e) {
      return e.status().value();
    }
  }

  @Test
  void callersWithoutAKnownRoleAreRejected() {
    assertThat(status(() -> Actor.from(as(null, "customer")))).isEqualTo(401);
    assertThat(status(() -> Actor.from(as("u1", "hacker")))).isEqualTo(401);
    assertThat(Actor.from(as("u1", "hacker, customer")).roles()).containsExactly("customer");
  }

  @Test
  void customersSeeOnlyTheirOwnProperty() {
    when(service.find("P1")).thenReturn(Optional.of(ownedBy("alice")));
    when(service.detail(any())).thenAnswer(i -> {
      Property p = i.getArgument(0);
      return new CustomerViews.PropertyDetail(p.getId(), p.getTitle(), p.getLocation(), p.getType(), p.getSource(), p.getSourceMode(),
          p.getIntent(), p.getBedrooms(), p.getArea(), p.getCreatedAt(), null, false, java.util.List.of());
    });
    assertThat(status(() -> controller.get("P1", as("alice", "customer")))).isEqualTo(200);
    assertThat(status(() -> controller.get("P1", as("bob", "customer")))).isEqualTo(404);
    assertThat(status(() -> controller.get("P1", as("ops-1", "operations")))).isEqualTo(200);
    // Staff without jobs.view (security admin) are treated like strangers.
    assertThat(status(() -> controller.get("P1", as("sec-1", "security_admin")))).isEqualTo(404);
  }

  @Test
  void theSampleWorkspaceIsPublicButOtherReportsAreNot() {
    when(service.workspace("SAMPLE")).thenReturn(Optional.of(new Workspace("SAMPLE", "{\"isSample\":true}", true, T)));
    when(service.workspace("P1")).thenReturn(Optional.of(new Workspace("P1", "{}", false, T)));
    when(service.find("P1")).thenReturn(Optional.of(ownedBy("alice")));
    when(service.workspaceBody(any())).thenAnswer(i -> ((Workspace) i.getArgument(0)).getBody());
    assertThat(controller.workspace("SAMPLE", as("bob", "customer")).getBody()).contains("isSample");
    assertThat(status(() -> controller.workspace("P1", as("bob", "customer")))).isEqualTo(404);
    when(service.current(any())).thenReturn(new ObjectMapper().createObjectNode());
    assertThat(status(() -> controller.workspace("P1", as("alice", "customer")))).isEqualTo(200);
  }

  @Test
  void onlyCustomersHaveMyProperties() {
    assertThat(status(() -> controller.mine(as("ops-1", "operations")))).isEqualTo(403);
    verify(service, never()).mine(any());
  }

  @Test
  void inspectorsCannotCreateProperties() {
    assertThat(status(() -> controller.create(null, as("ins-1", "inspector")))).isEqualTo(403);
  }

  @Test
  void jobEventsKeepTheCustomerViewOfTheJobCurrent() throws Exception {
    JobViewRepository jobs = mock(JobViewRepository.class);
    when(jobs.findById("JOB-1")).thenReturn(Optional.empty());
    when(jobs.save(any())).thenAnswer(i -> i.getArgument(0));
    var workspaces = mock(com.pi.property.readmodel.WorkspaceRepository.class);
    var listener = new InspectionEventsListener(jobs, workspaces, new ObjectMapper());
    var mapper = new ObjectMapper();
    listener.apply(mapper.readTree("""
        {"eventType":"InspectionScheduled","payload":{"jobId":"JOB-1","propertyId":"P1","product":"Inspection + Report","priceInr":14900,
         "status":"SCHEDULED","payment":"PAID","requestedAt":"2026-01-10T09:00:00+05:30","scheduledAt":"2026-01-18T10:00:00+05:30"}}"""));
    var saved = org.mockito.ArgumentCaptor.forClass(JobView.class);
    verify(jobs).save(saved.capture());
    assertThat(saved.getValue().getStatus()).isEqualTo("SCHEDULED");
    assertThat(saved.getValue().getScheduledAt()).isEqualTo(OffsetDateTime.parse("2026-01-18T10:00:00+05:30"));

    // Events about other aggregates (no job state) change nothing.
    listener.apply(mapper.readTree("{\"eventType\":\"ChecklistApproved\",\"payload\":{\"checklistId\":\"RES-V1\"}}"));
    verify(jobs).save(any());

    // A delivered report becomes the workspace, but never replaces the public sample.
    when(workspaces.findById("SAMPLE")).thenReturn(Optional.of(new Workspace("SAMPLE", "{}", true, T)));
    listener.apply(mapper.readTree("{\"eventType\":\"ReportPublished\",\"payload\":{\"propertyId\":\"SAMPLE\",\"workspace\":{\"isSample\":false}}}"));
    verify(workspaces, never()).save(any());
    when(workspaces.findById("P1")).thenReturn(Optional.empty());
    listener.apply(mapper.readTree("{\"eventType\":\"ReportPublished\",\"payload\":{\"propertyId\":\"P1\",\"workspace\":{\"isSample\":false,\"report\":{}}}}"));
    verify(workspaces).save(any());
  }
}

package com.pi.property.readmodel;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.io.InputStream;
import java.time.OffsetDateTime;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;

/**
 * Seeds the public sample workspace (fictional, labelled SAMPLE) on start-up, the same fixture the monolith uses. SEED_SAMPLE_DATA=false
 * leaves it out, as in production.
 * CI checks the two copies are identical.
 */
@Component
@ConditionalOnProperty(name = "app.seed-sample", havingValue = "true", matchIfMissing = true)
public class SampleWorkspace implements ApplicationRunner {
  private final WorkspaceRepository workspaces;
  private final ObjectMapper mapper;

  public SampleWorkspace(WorkspaceRepository workspaces, ObjectMapper mapper) {
    this.workspaces = workspaces;
    this.mapper = mapper;
  }

  @Override
  public void run(ApplicationArguments args) throws IOException {
    try (InputStream in = getClass().getResourceAsStream("/sample-workspace.json")) {
      if (in == null) throw new IllegalStateException("sample-workspace.json is missing");
      JsonNode sample = mapper.readTree(in);
      String id = sample.path("property").path("id").asString();
      if (!sample.path("isSample").asBoolean(false) || id.isEmpty()) throw new IllegalStateException("sample-workspace.json must be a sample");
      if (!workspaces.existsById(id)) workspaces.save(new Workspace(id, mapper.writeValueAsString(sample), true, OffsetDateTime.now()));
    }
  }
}

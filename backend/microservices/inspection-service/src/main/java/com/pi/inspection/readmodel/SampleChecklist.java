package com.pi.inspection.readmodel;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.domain.Checklist;
import com.pi.inspection.domain.ChecklistRecord;
import com.pi.inspection.domain.ChecklistRecordRepository;
import java.io.IOException;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/**
 * Seeds checklist v0 (sample) as the first published version, from the same fixture as the monolith (CI checks the copies
 * match). Real versions are drafted and approved in the Workforce app.
 */
@Component
public class SampleChecklist implements ApplicationRunner {
  public static final String ID = "RES-V0";
  /** The public sample property (its workspace is the sample report, never replaced by a delivery). Checked by a test against the fixture. */
  public static final String SAMPLE_PROPERTY_ID = "PI-IND-2026-000184";
  private final ChecklistRecordRepository checklists;
  private final ObjectMapper mapper;

  public SampleChecklist(ChecklistRecordRepository checklists, ObjectMapper mapper) {
    this.checklists = checklists;
    this.mapper = mapper;
  }

  @Override
  public void run(ApplicationArguments args) throws IOException {
    if (checklists.existsById(ID)) return;
    try (InputStream in = getClass().getResourceAsStream("/sample-inspection.json")) {
      if (in == null) throw new IllegalStateException("sample-inspection.json is missing");
      List<Checklist.Item> items = new ArrayList<>();
      for (JsonNode i : mapper.readTree(in).path("checklist")) {
        JsonNode m = i.path("measurement");
        items.add(new Checklist.Item(i.path("id").asText(), i.path("category").asText(), i.path("label").asText(), i.path("guidance").asText(),
            m.isObject() ? new Checklist.Measurement(m.path("label").asText(), m.path("unit").asText()) : null, null));
      }
      checklists.save(new ChecklistRecord(new Checklist(ID, "RES", 0,
          "Residential resale inspection (sample v0 — replace with the engineer-reviewed taxonomy)", Checklist.Status.PUBLISHED, items,
          "sample", null, "sample", "2026-01-01T00:00:00+05:30", "Sample checklist from SSOT Section 5")));
    }
  }
}

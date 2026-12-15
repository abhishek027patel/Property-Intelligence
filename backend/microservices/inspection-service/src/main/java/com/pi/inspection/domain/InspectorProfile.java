package com.pi.inspection.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/** An inspector: cities covered, leave and daily capacity (SSOT 140.4). Same fields as InspectorProfile in packages/domain. */
@Entity
@Table(name = "inspectors")
public class InspectorProfile {
  @Id private String id;
  @Column(nullable = false) private String name;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<String> cities = new ArrayList<>();
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<String> qualifications = new ArrayList<>();
  @Column(nullable = false) private boolean active;
  /** Keycloak subject of this inspector's account, once linked. */
  @Column(name = "user_id") private String userId;
  @JdbcTypeCode(SqlTypes.JSON) @Column(nullable = false, columnDefinition = "jsonb") private List<Unavailability> unavailable = new ArrayList<>();
  @Column(name = "daily_capacity", nullable = false) private int dailyCapacity;
  @Version private long version;

  /** Inclusive ISO dates, in India time. */
  public record Unavailability(LocalDate from, LocalDate to, String reason) {}

  protected InspectorProfile() {}

  public InspectorProfile(String id, String name, List<String> cities, List<String> qualifications, boolean active, String userId,
      List<Unavailability> unavailable, int dailyCapacity) {
    this.id = id;
    update(name, cities, qualifications, active, userId, unavailable, dailyCapacity);
  }

  public void update(String name, List<String> cities, List<String> qualifications, boolean active, String userId,
      List<Unavailability> unavailable, int dailyCapacity) {
    this.name = name;
    this.cities = new ArrayList<>(cities);
    this.qualifications = new ArrayList<>(qualifications);
    this.active = active;
    this.userId = userId;
    this.unavailable = new ArrayList<>(unavailable);
    this.dailyCapacity = dailyCapacity;
  }

  /** The signed-in user is this inspector (profile id in development, linked Keycloak user in production). */
  public boolean isUser(String actorId) {
    return id.equals(actorId) || (userId != null && userId.equals(actorId));
  }

  public String getId() { return id; }
  public String getName() { return name; }
  public List<String> getCities() { return cities; }
  public List<String> getQualifications() { return qualifications; }
  public boolean isActive() { return active; }
  public String getUserId() { return userId; }
  public List<Unavailability> getUnavailable() { return unavailable; }
  public int getDailyCapacity() { return dailyCapacity; }
  public long getVersion() { return version; }
}

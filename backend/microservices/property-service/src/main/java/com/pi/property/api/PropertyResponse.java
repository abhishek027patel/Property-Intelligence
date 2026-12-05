package com.pi.property.api;

import com.pi.property.domain.Property;

public record PropertyResponse(String id, String title, String location, String type) {
  public static PropertyResponse from(Property p) {
    return new PropertyResponse(p.getId(), p.getTitle(), p.getLocation(), p.getType());
  }
}

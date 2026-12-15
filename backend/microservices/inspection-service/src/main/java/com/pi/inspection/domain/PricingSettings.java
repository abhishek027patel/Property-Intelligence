package com.pi.inspection.domain;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.pi.inspection.readmodel.PricingView;
import com.pi.inspection.readmodel.PricingViewRepository;
import org.springframework.stereotype.Component;

/** The current pricing settings: the copy from SettingsChanged, or the defaults before any admin saved settings. */
@Component
public class PricingSettings {
  private final PricingViewRepository views;
  private final ObjectMapper mapper;

  public PricingSettings(PricingViewRepository views, ObjectMapper mapper) {
    this.views = views;
    this.mapper = mapper;
  }

  public Pricing.Settings current() {
    return views.findById(PricingView.ID).map(v -> {
      try {
        return Pricing.Settings.from(mapper.readTree(v.getBody()));
      } catch (JsonProcessingException e) {
        throw new IllegalStateException("The stored pricing settings are not JSON", e);
      }
    }).orElseGet(Pricing.Settings::defaults);
  }
}

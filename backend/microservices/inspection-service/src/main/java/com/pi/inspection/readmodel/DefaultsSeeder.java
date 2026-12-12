package com.pi.inspection.readmodel;

import com.pi.inspection.security.Defaults;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** Starts with the platform defaults (generated from packages/domain) until the first SettingsChanged event. */
@Component
public class DefaultsSeeder implements ApplicationRunner {
  private final PolicyViewRepository policies;
  private final ProductViewRepository products;

  public DefaultsSeeder(PolicyViewRepository policies, ProductViewRepository products) {
    this.policies = policies;
    this.products = products;
  }

  @Override
  public void run(ApplicationArguments args) {
    if (!policies.existsById(PolicyView.ID)) policies.save(new PolicyView(Defaults.TERMS_VERSION, Defaults.PRIVACY_NOTICE_VERSION));
    if (products.count() == 0) Defaults.PRODUCT_PRICES.forEach((name, price) -> products.save(new ProductView(name, price, true)));
  }
}

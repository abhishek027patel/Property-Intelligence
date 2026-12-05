package com.pi.property.domain;

import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;

public interface PropertyRepository extends JpaRepository<Property, String> {
  Optional<Property> findFirstBySourceIgnoreCase(String source);
}

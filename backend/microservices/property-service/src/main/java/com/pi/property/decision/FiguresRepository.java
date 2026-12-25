package com.pi.property.decision;

import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;

public interface FiguresRepository extends JpaRepository<Figures, String> {
  List<Figures> findByOwnerIdOrderByPropertyIdAsc(String ownerId);
}

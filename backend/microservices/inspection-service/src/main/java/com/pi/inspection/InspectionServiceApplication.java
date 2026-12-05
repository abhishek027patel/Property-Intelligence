package com.pi.inspection;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class InspectionServiceApplication {
  public static void main(String[] args) {
    SpringApplication.run(InspectionServiceApplication.class, args);
  }
}

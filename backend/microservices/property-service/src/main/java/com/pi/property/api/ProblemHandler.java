package com.pi.property.api;

import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** RFC 9457 problem details for domain errors (validation errors use Spring's built-in ProblemDetail). */
@RestControllerAdvice
public class ProblemHandler {
  @ExceptionHandler(PropertyService.DuplicatePropertyException.class)
  public ProblemDetail duplicate(PropertyService.DuplicatePropertyException e) {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
    problem.setTitle("This property may already exist");
    problem.setProperty("existingId", e.existingId());
    return problem;
  }
}

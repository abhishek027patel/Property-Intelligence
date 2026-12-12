package com.pi.inspection.api;

import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** RFC 9457 problems with the same type URIs as the monolith (backend/monolith/src/http/problem.ts). */
public class ApiProblem extends RuntimeException {
  private final HttpStatus status;
  private final String code;
  private final String title;

  public ApiProblem(HttpStatus status, String code, String title, String detail) {
    super(detail == null ? title : detail);
    this.status = status;
    this.code = code;
    this.title = title;
  }

  public static ApiProblem notFound(String what) {
    return new ApiProblem(HttpStatus.NOT_FOUND, "not-found", "Not found", what + " was not found.");
  }

  public HttpStatus status() { return status; }
  public String code() { return code; }

  @RestControllerAdvice
  public static class Handler {
    @ExceptionHandler(ApiProblem.class)
    public ProblemDetail handle(ApiProblem e) {
      ProblemDetail problem = ProblemDetail.forStatusAndDetail(e.status, e.getMessage());
      problem.setType(URI.create("https://docs.property-intelligence.local/problems/" + e.code));
      problem.setTitle(e.title);
      return problem;
    }
  }
}

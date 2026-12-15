package com.pi.inspection.api;

import java.net.URI;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.ProblemDetail;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;

/** RFC 9457 problems with the same type URIs as the monolith (backend/monolith/src/http/problem.ts). */
public class ApiProblem extends RuntimeException {
  private final HttpStatus status;
  private final String code;
  private final String title;
  private final List<FieldError> errors;

  /** One field problem (same shape as FieldError in the monolith). */
  public record FieldError(String field, String code, String message) {}

  public ApiProblem(HttpStatus status, String code, String title, String detail) {
    this(status, code, title, detail, List.of());
  }

  public ApiProblem(HttpStatus status, String code, String title, String detail, List<FieldError> errors) {
    super(detail == null ? title : detail);
    this.status = status;
    this.code = code;
    this.title = title;
    this.errors = errors;
  }

  public List<FieldError> errors() { return errors; }

  public static ApiProblem notFound(String what) {
    return new ApiProblem(HttpStatus.NOT_FOUND, "not-found", "Not found", what + " was not found.");
  }

  public HttpStatus status() { return status; }
  public String code() { return code; }

  @RestControllerAdvice
  public static class Handler {
    @ExceptionHandler(JobService.WorkflowConflict.class)
    public ProblemDetail workflow(JobService.WorkflowConflict e) {
      ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.CONFLICT, e.getMessage());
      problem.setType(URI.create("https://docs.property-intelligence.local/problems/conflict"));
      problem.setTitle("Not allowed in the current state");
      return problem;
    }

    @ExceptionHandler(com.pi.inspection.payments.PaymentGateway.GatewayError.class)
    public ProblemDetail gateway(com.pi.inspection.payments.PaymentGateway.GatewayError e) {
      ProblemDetail problem = ProblemDetail.forStatusAndDetail(HttpStatus.valueOf(e.status()), e.getMessage() == null ? e.title() : e.getMessage());
      problem.setType(URI.create("https://docs.property-intelligence.local/problems/" + e.code()));
      problem.setTitle(e.title());
      return problem;
    }

    @ExceptionHandler(ApiProblem.class)
    public ProblemDetail handle(ApiProblem e) {
      ProblemDetail problem = ProblemDetail.forStatusAndDetail(e.status, e.getMessage());
      problem.setType(URI.create("https://docs.property-intelligence.local/problems/" + e.code));
      problem.setTitle(e.title);
      if (!e.errors.isEmpty()) problem.setProperty("errors", e.errors);
      return problem;
    }
  }
}

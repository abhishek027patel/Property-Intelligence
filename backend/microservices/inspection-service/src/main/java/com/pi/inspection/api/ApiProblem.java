package com.pi.inspection.api;

import java.net.URI;
import java.util.List;
import org.springframework.dao.OptimisticLockingFailureException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.context.request.ServletWebRequest;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.servlet.mvc.method.annotation.ResponseEntityExceptionHandler;
import org.springframework.web.servlet.resource.NoResourceFoundException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.DatabindException;
import tools.jackson.databind.exc.InvalidTypeIdException;

/** RFC 9457 problems with the same type URIs and words as the monolith (backend/monolith/src/http/problem.ts). */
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

  public static ApiProblem notFound(String what) {
    return new ApiProblem(HttpStatus.NOT_FOUND, "not-found", "Not found", what + " was not found.");
  }

  public static ApiProblem conflict(String detail) {
    return new ApiProblem(HttpStatus.CONFLICT, "conflict", "Not allowed in the current state", detail);
  }

  public List<FieldError> errors() { return errors; }
  public HttpStatus status() { return status; }
  public String code() { return code; }

  /** One format for every error, also for what Spring refuses before our code runs: a wrong form, broken JSON, no such address. */
  @RestControllerAdvice
  public static class Handler extends ResponseEntityExceptionHandler {
    static ProblemDetail problem(int status, String code, String title, String detail, List<FieldError> errors, WebRequest request) {
      ProblemDetail problem = ProblemDetail.forStatus(status);
      problem.setType(URI.create("https://docs.property-intelligence.local/problems/" + code));
      problem.setTitle(title);
      problem.setDetail(detail == null ? title : detail);
      String correlationId = request.getHeader("X-Correlation-Id");
      if (correlationId != null) problem.setProperty("correlationId", correlationId);
      if (!errors.isEmpty()) problem.setProperty("errors", errors);
      return problem;
    }

    private static ProblemDetail invalid(List<FieldError> errors, WebRequest request) {
      return problem(400, "validation", "Request is not valid", "One or more fields are invalid.", errors, request);
    }

    @ExceptionHandler(JobService.WorkflowConflict.class)
    public ProblemDetail workflow(JobService.WorkflowConflict e, WebRequest request) {
      return handle(conflict(e.getMessage()), request);
    }

    @ExceptionHandler(com.pi.inspection.payments.PaymentGateway.GatewayError.class)
    public ProblemDetail gateway(com.pi.inspection.payments.PaymentGateway.GatewayError e, WebRequest request) {
      return problem(e.status(), e.code(), e.title(), e.getMessage(), List.of(), request);
    }

    @ExceptionHandler(ApiProblem.class)
    public ProblemDetail handle(ApiProblem e, WebRequest request) {
      return problem(e.status.value(), e.code, e.title, e.getMessage(), e.errors, request);
    }

    /** Two people changed the same record at the same moment: the second one is told, nothing is overwritten. */
    @ExceptionHandler(OptimisticLockingFailureException.class)
    public ProblemDetail changedMeanwhile(OptimisticLockingFailureException e, WebRequest request) {
      return handle(conflict("This record changed in the meantime. Reload it and try again."), request);
    }

    @Override
    protected ResponseEntity<Object> handleExceptionInternal(Exception e, Object body, HttpHeaders headers, HttpStatusCode status, WebRequest request) {
      return super.handleExceptionInternal(e, translated(e, status.value(), request), headers, status, request);
    }

    private static ProblemDetail translated(Exception e, int status, WebRequest request) {
      if (e instanceof MethodArgumentNotValidException invalid) {
        // rooms[0].lengthM is rooms.0.lengthM for our apps.
        return invalid(invalid.getBindingResult().getFieldErrors().stream()
            .map(f -> new FieldError(f.getField().replaceAll("\\[([^\\]]*)\\]", ".$1"), "invalid", f.getDefaultMessage())).toList(), request);
      }
      if (e instanceof HttpMessageNotReadableException unreadable) {
        // Readable JSON that does not fit the form, or no JSON at all.
        if (unreadable.getCause() instanceof DatabindException wrong) return invalid(List.of(new FieldError(wrong instanceof InvalidTypeIdException ? "type" : path(wrong), "invalid", "Not a valid value.")), request);
        if (unreadable.getCause() instanceof JacksonException) return problem(400, "invalid-json", "Body is not valid JSON", null, List.of(), request);
        return invalid(List.of(), request);
      }
      if (e instanceof NoResourceFoundException || e instanceof HttpRequestMethodNotSupportedException) {
        String at = request instanceof ServletWebRequest web ? web.getHttpMethod() + " " + web.getRequest().getRequestURI() : "this address";
        return problem(status, "not-found", "Not found", "No route for " + at, List.of(), request);
      }
      String reason = e instanceof ResponseStatusException refused ? refused.getReason() : null;
      return switch (status) {
        case 400 -> invalid(List.of(), request);
        case 401 -> problem(status, "unauthenticated", reason == null ? "Sign in required" : reason, null, List.of(), request);
        case 403 -> reason != null && !reason.startsWith("Needs ") ? problem(status, "forbidden", reason, null, List.of(), request)
            : problem(status, "forbidden", "Not allowed for this role", reason, List.of(), request);
        case 404 -> problem(status, "not-found", "Not found", reason, List.of(), request);
        case 503 -> problem(status, "not-configured", "Not configured", reason, List.of(), request);
        default -> problem(status, "invalid-request", "The request cannot be handled", reason, List.of(), request);
      };
    }

    private static String path(JacksonException e) {
      StringBuilder at = new StringBuilder();
      for (var step : e.getPath()) {
        if (!at.isEmpty()) at.append('.');
        at.append(step.getPropertyName() != null ? step.getPropertyName() : String.valueOf(step.getIndex()));
      }
      return at.toString();
    }
  }
}

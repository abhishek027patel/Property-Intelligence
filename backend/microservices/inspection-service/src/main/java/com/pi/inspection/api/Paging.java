package com.pi.inspection.api;

import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import java.util.function.Function;
import org.springframework.data.domain.Limit;
import org.springframework.http.ResponseEntity;

/**
 * Keyset paging for staff lists, as in the monolith (http/paging.ts): ?limit=1..1000 (default 100) and
 * ?cursor=<last id of the previous page>. The answer stays a list; X-Next-Cursor says that more may follow.
 */
public record Paging(int size, String after) {
  public static Paging of(HttpServletRequest request) {
    String limit = request.getParameter("limit");
    int size = 100;
    if (limit != null) {
      try {
        size = Integer.parseInt(limit.trim());
      } catch (NumberFormatException e) {
        size = 1000;
      }
      size = size > 0 ? Math.min(size, 1000) : 1000;
    }
    String cursor = request.getParameter("cursor");
    return new Paging(size, cursor != null && cursor.matches("[A-Za-z0-9_.:-]{1,100}") ? cursor : "");
  }

  public Limit limit() {
    return Limit.of(size);
  }

  public <T, V> ResponseEntity<List<V>> answer(List<T> rows, Function<T, String> id, Function<T, V> view) {
    ResponseEntity.BodyBuilder ok = ResponseEntity.ok();
    if (rows.size() == size) ok.header("X-Next-Cursor", id.apply(rows.getLast()));
    return ok.body(rows.stream().map(view).toList());
  }
}

package dev.pageloom;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * An answer other than 2xx. {@link #code} is stable (such as {@code DATA_INVALID}); messages may
 * change. Quote {@link #requestId} when you contact support.
 */
public final class PageloomError extends RuntimeException {
  public final int status;
  public final String code;
  public final String requestId;
  /** Every validation problem, when the request itself was refused. */
  public final List<Object> fields;
  /** More about the error, such as {@code errors} for {@code DATA_INVALID}. */
  public final Map<String, Object> details;
  /** The whole error body: a map, or the text when it was not JSON. */
  public final Object body;

  @SuppressWarnings("unchecked")
  public PageloomError(int status, Object body, String requestId) {
    super(messageOf(status, body));
    Map<String, Object> b = body instanceof Map ? (Map<String, Object>) body : Collections.emptyMap();
    this.status = status;
    this.code = b.get("code") instanceof String ? (String) b.get("code") : "HTTP_" + status;
    this.requestId = b.get("requestId") instanceof String ? (String) b.get("requestId") : requestId;
    this.fields = b.get("fields") instanceof List ? (List<Object>) b.get("fields") : Collections.emptyList();
    this.details =
        b.get("details") instanceof Map ? (Map<String, Object>) b.get("details") : Collections.emptyMap();
    this.body = body;
  }

  private static String messageOf(int status, Object body) {
    if (body instanceof Map && ((Map<?, ?>) body).get("message") instanceof String) {
      return (String) ((Map<?, ?>) body).get("message");
    }
    return "HTTP " + status;
  }
}

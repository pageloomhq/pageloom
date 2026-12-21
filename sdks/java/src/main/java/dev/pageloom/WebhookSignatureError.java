package dev.pageloom;

/** The signature did not match, or is too old. */
public final class WebhookSignatureError extends RuntimeException {
  public WebhookSignatureError(String message) {
    super(message);
  }
}

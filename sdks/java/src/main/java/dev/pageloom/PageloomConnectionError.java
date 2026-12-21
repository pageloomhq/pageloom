package dev.pageloom;

/** The request never got an answer: network failure or timeout, after the retries. */
public final class PageloomConnectionError extends RuntimeException {
  public PageloomConnectionError(String message, Throwable cause) {
    super(message, cause);
  }
}

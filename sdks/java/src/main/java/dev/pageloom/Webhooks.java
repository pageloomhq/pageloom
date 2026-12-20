package dev.pageloom;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.List;
import java.util.Map;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;

/** Checks Pageloom webhook signatures ({@code pageloom-signature: t=<unix>,v1=<hmac>}). */
public final class Webhooks {
  private Webhooks() {}

  /** {@link #verify(String, String, List, long, Long)} with a 300 second tolerance and the clock. */
  public static Map<String, Object> verify(String body, String header, List<String> secrets) {
    return verify(body, header, secrets, 300, null);
  }

  /**
   * Checks the header against the raw body and the endpoint's secrets ({@code whsec_...}) and
   * returns the parsed event. Pass the body exactly as it arrived. While a secret is being rotated,
   * pass both secrets.
   */
  @SuppressWarnings("unchecked")
  public static Map<String, Object> verify(
      String body, String header, List<String> secrets, long toleranceSeconds, Long now) {
    if (header == null || header.isEmpty()) throw new WebhookSignatureError("no pageloom-signature header");
    Long timestamp = null;
    List<String> signatures = new ArrayList<>();
    for (String part : header.split(",")) {
      String[] pair = part.trim().split("=", 2);
      if (pair.length != 2) continue;
      if (pair[0].equals("t")) {
        try {
          timestamp = Long.parseLong(pair[1]);
        } catch (NumberFormatException bad) {
          timestamp = null;
        }
      } else if (pair[0].equals("v1") && !pair[1].isEmpty()) signatures.add(pair[1]);
    }
    if (timestamp == null || signatures.isEmpty()) {
      throw new WebhookSignatureError("malformed pageloom-signature header");
    }
    long current = now != null ? now : System.currentTimeMillis() / 1000;
    if (Math.abs(current - timestamp) > toleranceSeconds) throw new WebhookSignatureError("signature too old");
    byte[] signed = (timestamp + "." + body).getBytes(StandardCharsets.UTF_8);
    for (String secret : secrets) {
      byte[] expected = HexFormat.of().formatHex(hmac(secret, signed)).getBytes(StandardCharsets.US_ASCII);
      for (String signature : signatures) {
        if (MessageDigest.isEqual(expected, signature.getBytes(StandardCharsets.US_ASCII))) {
          return (Map<String, Object>) Json.parse(body);
        }
      }
    }
    throw new WebhookSignatureError("signature does not match");
  }

  private static byte[] hmac(String secret, byte[] data) {
    try {
      Mac mac = Mac.getInstance("HmacSHA256");
      mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
      return mac.doFinal(data);
    } catch (GeneralSecurityException impossible) {
      throw new IllegalStateException(impossible);
    }
  }
}

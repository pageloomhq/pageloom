package dev.pageloom;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * A small JSON reader and writer, so the SDK needs nothing beyond the JDK. Objects are
 * {@code Map<String, Object>} (keys in order), arrays {@code List<Object>}, numbers {@code Long}
 * when whole and {@code Double} otherwise, plus {@code String}, {@code Boolean} and {@code null}.
 */
public final class Json {
  private final String text;
  private int at;

  private Json(String text) {
    this.text = text;
  }

  /** Reads one JSON value; throws IllegalArgumentException on anything else. */
  public static Object parse(String text) {
    Json reader = new Json(text);
    reader.space();
    Object value = reader.value(0);
    reader.space();
    if (reader.at != text.length()) throw reader.fail("unexpected text after the value");
    return value;
  }

  /** Writes a value: maps, lists, arrays of objects, strings, numbers, booleans and null. */
  public static String stringify(Object value) {
    StringBuilder out = new StringBuilder();
    write(out, value);
    return out.toString();
  }

  private IllegalArgumentException fail(String why) {
    return new IllegalArgumentException("JSON: " + why + " at " + at);
  }

  private void space() {
    while (at < text.length()) {
      char c = text.charAt(at);
      if (c != ' ' && c != '\n' && c != '\r' && c != '\t') return;
      at++;
    }
  }

  private Object value(int depth) {
    if (depth > 512) throw fail("too deep");
    if (at >= text.length()) throw fail("unexpected end");
    char c = text.charAt(at);
    switch (c) {
      case '{':
        return object(depth);
      case '[':
        return array(depth);
      case '"':
        return string();
      case 't':
        return word("true", Boolean.TRUE);
      case 'f':
        return word("false", Boolean.FALSE);
      case 'n':
        return word("null", null);
      default:
        if (c == '-' || (c >= '0' && c <= '9')) return number();
        throw fail("unexpected character");
    }
  }

  private Object word(String word, Object value) {
    if (!text.startsWith(word, at)) throw fail("unexpected word");
    at += word.length();
    return value;
  }

  private Map<String, Object> object(int depth) {
    Map<String, Object> out = new LinkedHashMap<>();
    at++;
    space();
    if (at < text.length() && text.charAt(at) == '}') {
      at++;
      return out;
    }
    while (true) {
      space();
      if (at >= text.length() || text.charAt(at) != '"') throw fail("expected a key");
      String key = string();
      space();
      if (at >= text.length() || text.charAt(at) != ':') throw fail("expected ':'");
      at++;
      space();
      out.put(key, value(depth + 1));
      space();
      if (at >= text.length()) throw fail("unexpected end");
      char c = text.charAt(at++);
      if (c == '}') return out;
      if (c != ',') throw fail("expected ',' or '}'");
    }
  }

  private List<Object> array(int depth) {
    List<Object> out = new ArrayList<>();
    at++;
    space();
    if (at < text.length() && text.charAt(at) == ']') {
      at++;
      return out;
    }
    while (true) {
      space();
      out.add(value(depth + 1));
      space();
      if (at >= text.length()) throw fail("unexpected end");
      char c = text.charAt(at++);
      if (c == ']') return out;
      if (c != ',') throw fail("expected ',' or ']'");
    }
  }

  private String string() {
    StringBuilder out = new StringBuilder();
    at++;
    while (true) {
      if (at >= text.length()) throw fail("unterminated string");
      char c = text.charAt(at++);
      if (c == '"') return out.toString();
      if (c < 0x20) throw fail("control character in string");
      if (c != '\\') {
        out.append(c);
        continue;
      }
      if (at >= text.length()) throw fail("unterminated escape");
      char e = text.charAt(at++);
      switch (e) {
        case '"': out.append('"'); break;
        case '\\': out.append('\\'); break;
        case '/': out.append('/'); break;
        case 'b': out.append('\b'); break;
        case 'f': out.append('\f'); break;
        case 'n': out.append('\n'); break;
        case 'r': out.append('\r'); break;
        case 't': out.append('\t'); break;
        case 'u':
          if (at + 4 > text.length()) throw fail("short \\u escape");
          try {
            out.append((char) Integer.parseInt(text.substring(at, at + 4), 16));
          } catch (NumberFormatException bad) {
            throw fail("bad \\u escape");
          }
          at += 4;
          break;
        default:
          throw fail("bad escape");
      }
    }
  }

  private Object number() {
    int start = at;
    if (text.charAt(at) == '-') at++;
    boolean whole = true;
    while (at < text.length()) {
      char c = text.charAt(at);
      if (c >= '0' && c <= '9') at++;
      else if (c == '.' || c == 'e' || c == 'E' || c == '+' || c == '-') {
        whole = false;
        at++;
      } else break;
    }
    String digits = text.substring(start, at);
    try {
      if (whole) {
        try {
          return Long.parseLong(digits);
        } catch (NumberFormatException big) {
          return Double.parseDouble(digits);
        }
      }
      return Double.parseDouble(digits);
    } catch (NumberFormatException bad) {
      throw fail("bad number");
    }
  }

  private static void write(StringBuilder out, Object value) {
    if (value == null) out.append("null");
    else if (value instanceof String) quote(out, (String) value);
    else if (value instanceof Boolean) out.append(value);
    else if (value instanceof Double || value instanceof Float) {
      double d = ((Number) value).doubleValue();
      if (Double.isNaN(d) || Double.isInfinite(d)) throw new IllegalArgumentException("JSON has no " + d);
      if (d == Math.rint(d) && Math.abs(d) < 1e15) out.append((long) d);
      else out.append(d);
    } else if (value instanceof Number) out.append(value);
    else if (value instanceof Map) {
      out.append('{');
      boolean first = true;
      for (Map.Entry<?, ?> entry : ((Map<?, ?>) value).entrySet()) {
        if (!first) out.append(',');
        first = false;
        quote(out, String.valueOf(entry.getKey()));
        out.append(':');
        write(out, entry.getValue());
      }
      out.append('}');
    } else if (value instanceof Iterable) {
      out.append('[');
      boolean first = true;
      for (Object item : (Iterable<?>) value) {
        if (!first) out.append(',');
        first = false;
        write(out, item);
      }
      out.append(']');
    } else if (value instanceof Object[]) write(out, java.util.Arrays.asList((Object[]) value));
    else throw new IllegalArgumentException("cannot write " + value.getClass().getName() + " as JSON");
  }

  private static void quote(StringBuilder out, String text) {
    out.append('"');
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      switch (c) {
        case '"': out.append("\\\""); break;
        case '\\': out.append("\\\\"); break;
        case '\n': out.append("\\n"); break;
        case '\r': out.append("\\r"); break;
        case '\t': out.append("\\t"); break;
        default:
          if (c < 0x20) out.append(String.format("\\u%04x", (int) c));
          else out.append(c);
      }
    }
    out.append('"');
  }
}

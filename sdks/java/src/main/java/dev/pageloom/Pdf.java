package dev.pageloom;

import java.util.List;

/** A PDF answer: its bytes, the file name the server gave (or null) and the render warnings. */
public record Pdf(byte[] bytes, String fileName, List<Object> warnings) {}

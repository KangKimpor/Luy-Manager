package com.luymanager.nativeapp;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.text.NumberFormat;
import java.util.Locale;

final class Money {
  static final long MAX_MINOR = 9007199254740991L;

  /**
   * Formatting runs for every row, heading and total on a screen. Building a new
   * NumberFormat each time was measurable on long lists, so the formatter is
   * reused per thread and its digit settings reset by each caller.
   */
  private static final ThreadLocal<NumberFormat> NUMBERS =
      ThreadLocal.withInitial(() -> NumberFormat.getNumberInstance(Locale.US));

  private static NumberFormat numbers() {
    NumberFormat format = NUMBERS.get();
    format.setGroupingUsed(true);
    return format;
  }

  static String currency(String value) {
    if (!value.equals("USD") && !value.equals("KHR"))
      throw new IllegalArgumentException("Unknown currency");
    return value;
  }

  static long checked(long minor) {
    if (minor > MAX_MINOR || minor < -MAX_MINOR)
      throw new IllegalArgumentException("Amount is too large");
    return minor;
  }

  static long parse(String text) {
    if (!text.matches("[0-9]+(?:\\.[0-9]{1,2})?"))
      throw new IllegalArgumentException("Enter an amount with up to two decimal places");
    return checked(new BigDecimal(text).movePointRight(2).longValueExact());
  }

  static long add(long a, long b) {
    return checked(Math.addExact(a, b));
  }

  static long convert(long minor, String from, String to, BigDecimal usdKhr) {
    currency(from);
    currency(to);
    if (from.equals(to)) return checked(minor);
    if (usdKhr.signum() <= 0) throw new IllegalArgumentException("Invalid exchange rate");
    BigDecimal value = BigDecimal.valueOf(minor);
    return checked(
        (from.equals("USD")
                ? value.multiply(usdKhr)
                : value.divide(usdKhr, 0, RoundingMode.HALF_UP))
            .setScale(0, RoundingMode.HALF_UP)
            .longValueExact());
  }

  static String decimal(long minor) {
    return BigDecimal.valueOf(checked(minor), 2).toPlainString();
  }

  static String format(long minor, String currency) {
    currency(currency);
    NumberFormat f = numbers();
    f.setMinimumFractionDigits(2);
    f.setMaximumFractionDigits(2);
    String n = f.format(BigDecimal.valueOf(Math.abs(checked(minor)), 2));
    return (minor < 0 ? "-" : "") + (currency.equals("USD") ? "$" + n : n + " KHR");
  }

  /** The web app's formatMoney: "$1,234.50", "12,500៛", "9,993.55៛". */
  static String display(long minor, String currency) {
    currency(currency);
    long magnitude = Math.abs(checked(minor));
    NumberFormat f = numbers();
    boolean whole = currency.equals("KHR") && magnitude % 100 == 0;
    f.setMinimumFractionDigits(whole ? 0 : 2);
    f.setMaximumFractionDigits(whole ? 0 : 2);
    String n = f.format(BigDecimal.valueOf(magnitude, 2));
    return (minor < 0 ? "-" : "") + (currency.equals("USD") ? "$" + n : n + "៛");
  }

  /**
   * Mirrors `formatKeypadAmount` on the web: typing "5" shows "$5" instead of "$5.00",
   * empty shows only the currency symbol, and "5." keeps the decimal point visible.
   */
  static String formatKeypad(String raw, String currency) {
    currency(currency);
    boolean usd = currency.equals("USD");
    String symbol = usd ? "$" : "៛";
    if (raw == null || raw.isEmpty()) return symbol;
    int dot = raw.indexOf('.');
    String whole = dot >= 0 ? raw.substring(0, dot) : raw;
    String frac = dot >= 0 ? raw.substring(dot + 1) : null;
    if (whole.isEmpty()) whole = "0";
    StringBuilder grouped = new StringBuilder(whole.length() + whole.length() / 3);
    int len = whole.length();
    for (int i = 0; i < len; i++) {
      if (i > 0 && (len - i) % 3 == 0) grouped.append(',');
      grouped.append(whole.charAt(i));
    }
    String body = frac != null ? grouped + "." + frac : grouped.toString();
    return usd ? symbol + body : body + symbol;
  }

  /**
   * Mirrors `pastedAmount` on the web: rejects a mismatched currency and validates exact decimal
   * text with up to two fractional places.
   */
  static String parsePasted(String input, String currency) {
    currency(currency);
    String text = input == null ? "" : input.trim();
    boolean usd = currency.equals("USD");
    if (usd ? text.matches("(?i).*(KHR|៛).*") : text.matches("(?i).*(USD|\\$).*")) {
      throw new IllegalArgumentException(
          "Choose a " + (usd ? "KHR" : "USD") + " account first.");
    }
    String raw =
        (usd
                ? text.replaceAll("(?i)^(?:USD\\s*|\\$\\s*)|\\s*USD$", "")
                : text.replaceAll("(?i)^(?:KHR\\s*)|\\s*(?:KHR|៛)$", ""))
            .trim();
    if (!raw.matches("(?:\\d+|\\d{1,3}(?:,\\d{3})+)(?:\\.\\d{1,2})?")) {
      throw new IllegalArgumentException("Paste a positive amount with up to two decimal places.");
    }
    String normalized = raw.replace(",", "").replaceFirst("^0+(?=\\d)", "");
    parse(normalized);
    return normalized;
  }
}

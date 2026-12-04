package com.faithtech.sms.service;

public final class PhoneNumberUtils {

    private PhoneNumberUtils() {
    }

    /**
     * Normalizes common US/international phone inputs into E.164 format where possible.
     * Examples:
     * - "555-123-4567" -> "+15551234567"
     * - "(555) 123-4567" -> "+15551234567"
     * - "15551234567" -> "+15551234567"
     * - "+15551234567" -> "+15551234567"
     */
    public static String normalize(String raw) {
        if (raw == null) {
            return null;
        }
        String trimmed = raw.trim();
        if (trimmed.isEmpty()) {
            return "";
        }
        String digits = trimmed.replaceAll("\\D", "");
        if (digits.length() == 10) {
            return "+1" + digits;
        }
        if (digits.length() == 11 && digits.startsWith("1")) {
            return "+" + digits;
        }
        if (trimmed.startsWith("+") && !digits.isEmpty()) {
            return "+" + digits;
        }
        return trimmed;
    }
}

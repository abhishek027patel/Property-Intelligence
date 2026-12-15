package com.pi.inspection.api;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import java.util.List;

/** Matches the booking body in the OpenAPI contract and bookingSchema in the monolith. */
public record BookingRequest(
    @NotBlank @Size(max = 60) String product,
    @Size(max = 1000) String notes,
    @Size(max = 200) String accessContact,
    @Size(max = 3) List<LocalDate> preferredDates,
    @Pattern(regexp = "^(\\+91[\\s-]?)?[6-9]\\d{4}[\\s-]?\\d{5}$", message = "Enter a 10-digit Indian mobile number") String phone,
    Boolean whatsappOptIn,
    Boolean acceptPolicies,
    /** A coupon code, if the customer has one (an offer without a code applies by itself). */
    @Size(max = 20) String coupon) {

  String notesOrEmpty() { return notes == null ? "" : notes.trim(); }
  String accessContactOrEmpty() { return accessContact == null ? "" : accessContact.trim(); }
  List<LocalDate> dates() { return preferredDates == null ? List.of() : preferredDates; }
  boolean acceptsPolicies() { return Boolean.TRUE.equals(acceptPolicies); }

  /** +91 and the last 10 digits, or null. */
  String e164() {
    if (phone == null || phone.isBlank()) return null;
    String digits = phone.replaceAll("[^\\d]", "");
    return "+91" + digits.substring(digits.length() - 10);
  }

  /** WhatsApp only with a number and an explicit opt-in. */
  boolean whatsapp() { return e164() != null && Boolean.TRUE.equals(whatsappOptIn); }
}

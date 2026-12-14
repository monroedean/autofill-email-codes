import { describe, expect, test } from "vitest";

import { extractOtp } from "../src/lib/otp-extractor.js";

const now = Date.now();

const fixtures = [
  {
    name: "google sign-in",
    email: {
      from: "Google <no-reply@accounts.google.com>",
      subject: "Your Google verification code",
      bodyText:
        "Your verification code is 123456. Enter it to continue signing in.",
      receivedAt: new Date(now).toISOString(),
    },
    expected: "123456",
  },
  {
    name: "github 2fa",
    email: {
      from: "GitHub <noreply@github.com>",
      subject: "Authentication code",
      bodyText: "Use this authentication code to finish signing in: 654321",
      receivedAt: new Date(now).toISOString(),
    },
    expected: "654321",
  },
  {
    name: "stripe login",
    email: {
      from: "Stripe <support@stripe.com>",
      subject: "Confirm your sign-in",
      bodyText: "Your one-time code is 482991 and expires soon.",
      receivedAt: new Date(now).toISOString(),
    },
    expected: "482991",
  },
  {
    name: "shipping notification negative",
    email: {
      from: "Store <noreply@store.example>",
      subject: "Your order update",
      bodyText: "Order 123456 has shipped. Tracking number 99887766.",
      receivedAt: new Date(now).toISOString(),
    },
    expected: null,
  },
  {
    name: "receipt negative",
    email: {
      from: "Receipt <security@receipts.example>",
      subject: "Your receipt",
      bodyText: "Thanks for paying. Total amount $123456 is now posted.",
      receivedAt: new Date(now).toISOString(),
    },
    expected: null,
  },
  {
    name: "old code rejected",
    email: {
      from: "Microsoft <account-security-noreply@accountprotection.microsoft.com>",
      subject: "Your Microsoft account security code",
      bodyText: "Use 778899 as your Microsoft account security code.",
      receivedAt: new Date(now - 6 * 60 * 1000).toISOString(),
    },
    expected: null,
  },
];

describe("extractOtp", () => {
  test.each(fixtures)("$name", ({ email, expected }) => {
    const result = extractOtp(email);
    expect(result?.code ?? null).toBe(expected);
  });

  test("returns confidence and expiry metadata", () => {
    const result = extractOtp({
      from: "No Reply <noreply@example.com>",
      subject: "Your verification code",
      bodyText: "Verification code: 112233",
      receivedAt: new Date(now).toISOString(),
    });

    expect(result).not.toBeNull();
    expect(result.confidence).toBeGreaterThanOrEqual(0.6);
    expect(new Date(result.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  test.each([
    {
      name: "in order to phrase not treated as purchase order",
      subject: "Verify your sign-in",
      bodyText: "In order to verify your identity, your security code is 123456.",
      expected: "123456",
    },
    {
      name: "single-use code phrase",
      subject: "Sign-in alert",
      bodyText: "Single-use code: 654321",
      expected: "654321",
    },
    {
      name: "enter this code phrase",
      subject: "Account check",
      bodyText: "Enter this code: 444555",
      expected: "444555",
    },
    {
      name: "verification subject with long greeting before digits",
      subject: "Your verification code",
      bodyText:
        "Hello valued customer, thank you for banking with us today. We noticed a sign-in request from your browser and generated 789012 for you.",
      expected: "789012",
    },
  ])("$name", ({ subject, bodyText, expected }) => {
    const result = extractOtp({
      subject,
      bodyText,
      receivedAt: new Date(now).toISOString(),
    });
    expect(result?.code ?? null).toBe(expected);
  });
});

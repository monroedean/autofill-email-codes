import { expect, test, vi } from "vitest";
import {
  locateOtpTarget,
  fillInputs,
} from "../src/content/otp-field-detector.js";

test.each([
  '<input type="password" autocomplete="one-time-code">',
  '<input type="hidden" name="otp">',
  '<input name="otp" readonly>',
  '<input name="otp" value="1">',
  '<div hidden><input name="otp"></div>',
  '<input name="postalCode" inputmode="numeric" maxlength="6">',
  '<input placeholder="CVV security code">',
  '<input name="otp" maxlength="5">',
  '<input type="number" maxlength="6">',
])("ignores inappropriate destinations %s", (html) => {
  document.body.innerHTML = html;
  expect(locateOtpTarget(document, 6)).toBeNull();
});

test.each(["Six-digit code", "6 digit code", "Six‑digit passcode"])(
  "recognizes %s and enforces its length",
  (label) => {
    document.body.innerHTML =
      '<label for="challenge">' + label + '</label><input id="challenge">';
    expect(locateOtpTarget(document, 6)).toEqual([
      document.querySelector("input"),
    ]);
    expect(locateOtpTarget(document, 5)).toBeNull();
  },
);

test("doesn't merge groups or truncate digits", () => {
  const group =
    '<div role="group" aria-label="Verification code">' +
    '<input maxlength="1" inputmode="numeric">'.repeat(4) +
    "</div>";
  document.body.innerHTML = group + group;
  expect(locateOtpTarget(document, 8)).toBeNull();
  const inputs = locateOtpTarget(document, 4);
  expect(inputs).toHaveLength(4);
  fillInputs(inputs, "123456");
  expect(inputs.every((field) => !field.value)).toBe(true);
});

test("fills a controlled input via the native setter and emits input and change without submitting", () => {
  document.body.innerHTML =
    '<form><label id="name">Authentication code</label><input aria-labelledby="name"></form>';
  const inputs = locateOtpTarget(document, 6);
  const handler = vi.fn();
  for (const event of ["input", "change", "submit"])
    inputs[0].form.addEventListener(event, handler);
  Object.defineProperty(inputs[0], "value", {
    set() {
      throw new Error("instance setter");
    },
    get: Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")
      .get,
  });
  fillInputs(inputs, "000123");
  expect(inputs[0].value).toBe("000123");
  expect(handler.mock.calls.map(([event]) => event.type)).toEqual([
    "input",
    "change",
  ]);
});

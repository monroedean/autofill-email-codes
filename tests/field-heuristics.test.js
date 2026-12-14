import { describe, expect, test } from "vitest";

import { findOtpField } from "../src/lib/field-heuristics.js";

function mount(html) {
  document.body.innerHTML = html;
  return document;
}

describe("findOtpField", () => {
  test("prefers autocomplete one-time-code", () => {
    const doc = mount(`
      <form>
        <input id="email" />
        <input id="otp" autocomplete="one-time-code" />
      </form>
    `);

    expect(findOtpField(doc)?.id).toBe("otp");
  });

  test("detects labelled numeric field", () => {
    const doc = mount(`
      <form>
        <label for="code">Verification code</label>
        <input id="code" inputmode="numeric" maxlength="6" />
      </form>
    `);

    expect(findOtpField(doc)?.id).toBe("code");
  });

  test("detects multi-input grid", () => {
    const doc = mount(`
      <form>
        <label>Security code</label>
        <div>
          <input id="a" inputmode="numeric" maxlength="1" />
          <input id="b" inputmode="numeric" maxlength="1" />
          <input id="c" inputmode="numeric" maxlength="1" />
          <input id="d" inputmode="numeric" maxlength="1" />
          <input id="e" inputmode="numeric" maxlength="1" />
          <input id="f" inputmode="numeric" maxlength="1" />
        </div>
      </form>
    `);

    expect(findOtpField(doc)?.id).toBe("a");
  });

  test("ignores disabled fields", () => {
    const doc = mount(`
      <form>
        <input id="disabled" autocomplete="one-time-code" disabled />
        <input id="fallback" inputmode="numeric" maxlength="6" aria-label="OTP code" />
      </form>
    `);

    expect(findOtpField(doc)?.id).toBe("fallback");
  });
});

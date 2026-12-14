import { findTarget } from "../lib/field-heuristics.js";

export function locateOtpTarget(doc, length) {
  const target = findTarget(doc, length);
  if (!target) return null;
  const inputs = target.group || [target.field];
  if (inputs.some((input) => input.value || !input.isConnected)) return null;
  return inputs;
}

export function fillInputs(inputs, code) {
  if (inputs.length !== 1 && inputs.length !== code.length) return;
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    "value",
  ).set;
  inputs.forEach((input, index) => {
    // Bypass instance value trackers used by controlled inputs.
    setter.call(input, inputs.length === 1 ? code : code[index]);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  });
  inputs.at(-1)?.focus({ preventScroll: true });
}

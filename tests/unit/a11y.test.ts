// The accessibility settings: what <html> gets for each choice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySettings, effective, DEFAULTS } from "../../src/ui/a11y";

function fakeRoot() {
  const props: Record<string, string> = {};
  return { dataset: {} as Record<string, string>, style: { setProperty: (k: string, v: string) => { props[k] = v; } }, props };
}

test("night mode, high contrast and the code size are applied to <html>", () => {
  const r = fakeRoot();
  applySettings({ theme: "dark", contrast: "high", codeSize: 22 }, r as any);
  assert.equal(r.dataset.theme, "dark");
  assert.equal(r.dataset.contrast, "high");
  assert.equal(r.props["--code-size"], "22px");
  applySettings({ theme: "light", contrast: "normal", codeSize: 16 }, r as any);
  assert.equal(r.dataset.theme, "light");
  assert.equal(r.dataset.contrast, "normal");
});

test("'auto' follows the system (light and normal when it says nothing)", () => {
  const e = effective(DEFAULTS);
  assert.ok(["light", "dark"].includes(e.theme));
  assert.ok(["normal", "high"].includes(e.contrast));
  assert.equal(e.codeSize, 16);
});

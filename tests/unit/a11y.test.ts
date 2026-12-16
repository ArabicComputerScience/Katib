// The accessibility settings: what <html> gets for each choice.
import { test } from "node:test";
import assert from "node:assert/strict";
import { applySettings, effective, DEFAULTS, zoomed, loadSettings } from "../../src/ui/a11y";

function fakeRoot() {
  const props: Record<string, string> = {};
  return { dataset: {} as Record<string, string>, style: { setProperty: (k: string, v: string) => { props[k] = v; } }, props };
}

test("night mode, high contrast and the code size are applied to <html>", () => {
  const r = fakeRoot();
  applySettings({ theme: "dark", contrast: "high", codeSize: 22, filesSize: 12, goalsSize: 24 }, r as any);
  assert.equal(r.dataset.theme, "dark");
  assert.equal(r.dataset.contrast, "high");
  assert.equal(r.props["--code-size"], "22px");
  assert.equal(r.props["--zoom-files"], "0.75");
  assert.equal(r.props["--zoom-goals"], "1.5");
  applySettings({ ...DEFAULTS, theme: "light", contrast: "normal" }, r as any);
  assert.equal(r.dataset.theme, "light");
  assert.equal(r.dataset.contrast, "normal");
});

test("'auto' follows the system (light and normal when it says nothing)", () => {
  const e = effective(DEFAULTS);
  assert.ok(["light", "dark"].includes(e.theme));
  assert.ok(["normal", "high"].includes(e.contrast));
  assert.equal(e.codeSize, 16);
});

test("zoom: one step at a time, inside its limits, and back to the original size", () => {
  assert.equal(zoomed(16, 1), 18);
  assert.equal(zoomed(16, -1), 14);
  assert.equal(zoomed(40, 1), 40);
  assert.equal(zoomed(12, -1), 12);
  assert.equal(zoomed(30, 0), 16);
});

test("zoom: each area keeps its own size; an old single size covers the editor and the goals", () => {
  const store = (v: object) => { (globalThis as any).localStorage = { getItem: () => JSON.stringify(v) }; };
  const sizes = () => { const s = loadSettings(); return [s.filesSize, s.codeSize, s.goalsSize]; };
  store({ codeSize: 20 });
  assert.deepEqual(sizes(), [16, 20, 20]);
  store({ codeSize: 20, filesSize: 14, goalsSize: 99 });
  assert.deepEqual(sizes(), [14, 20, 40]);
  store({});
  assert.deepEqual(sizes(), [16, 16, 16]);
  delete (globalThis as any).localStorage;
});

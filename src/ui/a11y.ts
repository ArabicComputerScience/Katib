// Accessibility: night mode, high contrast and the size of the code text.
//
// Two buttons in the header, − and +, zoom one area of the window: the files,
// the editor, the goals or the symbols, the one last clicked (or typed in). The percentage
// between them goes back to 100%. A third button opens a small menu. The choices are kept in
// localStorage ("katib.a11y") and applied as attributes on <html>:
//   data-theme="light" | "dark"      (from "auto": the system's setting)
//   data-contrast="normal" | "high"  (from "auto": the system's setting)
//   --code-size: 12px … 40px         (the editor)
//   --zoom-files, --zoom-goals, --zoom-symbols   (the panels: 0.75 … 2.5)
// style.css defines every colour of the page and of the code from these.

import { ar } from "../i18n";

export type ThemeChoice = "auto" | "light" | "dark";
export type ContrastChoice = "auto" | "normal" | "high";
/** The areas of the window, each with its own zoom. */
export type Region = "files" | "editor" | "goals" | "symbols";
/** Sizes are in px of code text; DEFAULTS.codeSize is 100%. */
export interface A11ySettings { theme: ThemeChoice; contrast: ContrastChoice; codeSize: number; filesSize: number; goalsSize: number; symbolsSize: number }
const SIZE = { files: "filesSize", editor: "codeSize", goals: "goalsSize", symbols: "symbolsSize" } as const;

const KEY = "katib.a11y";
export const DEFAULTS: A11ySettings = { theme: "auto", contrast: "auto", codeSize: 16, filesSize: 16, goalsSize: 16, symbolsSize: 16 };
const MIN = 12, MAX = 40, STEP = 2;

export function loadSettings(): A11ySettings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    // Before 0.3.8 one size was for the editor and the goals.
    const s = { ...DEFAULTS, goalsSize: saved.codeSize, ...saved };
    if (!["auto", "light", "dark"].includes(s.theme)) s.theme = DEFAULTS.theme;
    if (!["auto", "normal", "high"].includes(s.contrast)) s.contrast = DEFAULTS.contrast;
    for (const k of Object.values(SIZE)) s[k] = Math.min(MAX, Math.max(MIN, Number(s[k]) || DEFAULTS[k]));
    return s;
  } catch { return { ...DEFAULTS }; }
}

const media = (q: string) => (typeof matchMedia === "function" ? matchMedia(q) : null);
const systemDark = media("(prefers-color-scheme: dark)");
const systemHigh = media("(prefers-contrast: more)");

/** What the page actually shows for these settings. */
export function effective(s: A11ySettings) {
  const theme = s.theme === "auto" ? (systemDark?.matches ? "dark" : "light") : s.theme;
  const contrast = s.contrast === "auto" ? (systemHigh?.matches ? "high" : "normal") : s.contrast;
  return { theme, contrast, codeSize: s.codeSize, filesSize: s.filesSize, goalsSize: s.goalsSize, symbolsSize: s.symbolsSize };
}

export function applySettings(s: A11ySettings, root: HTMLElement = document.documentElement) {
  const e = effective(s);
  root.dataset.theme = e.theme;
  root.dataset.contrast = e.contrast;
  root.style.setProperty("--code-size", e.codeSize + "px");
  root.style.setProperty("--zoom-files", String(e.filesSize / DEFAULTS.filesSize));
  root.style.setProperty("--zoom-goals", String(e.goalsSize / DEFAULTS.goalsSize));
  root.style.setProperty("--zoom-symbols", String(e.symbolsSize / DEFAULTS.symbolsSize));
}

/** The code size after one step of zoom: 1 bigger, -1 smaller, 0 the original size. */
export function zoomed(codeSize: number, step: -1 | 0 | 1): number {
  return step === 0 ? DEFAULTS.codeSize : Math.min(MAX, Math.max(MIN, codeSize + step * STEP));
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** The header button and its menu. `onChange` runs after each change (the
 *  editors measure their text again when its size changes). */
export function accessibilityMenu(regions: Record<Region, HTMLElement>, onChange: () => void = () => {}): HTMLElement {
  let settings = loadSettings();
  applySettings(settings);
  const save = () => {
    localStorage.setItem(KEY, JSON.stringify(settings));
    applySettings(settings);
    render();
    onChange();
  };
  // "Auto" follows the system while the page is open.
  systemDark?.addEventListener?.("change", () => applySettings(settings));
  systemHigh?.addEventListener?.("change", () => applySettings(settings));

  const wrap = el("div", "a11y-wrap");
  const button = el("button", "btn a11y-btn", "◐");
  button.type = "button";
  button.title = ar.a11yButton;
  button.setAttribute("aria-label", ar.a11yButton);
  button.setAttribute("aria-haspopup", "true");
  button.setAttribute("aria-expanded", "false");
  const menu = el("div", "a11y-menu");
  menu.setAttribute("role", "dialog");
  menu.setAttribute("aria-label", ar.a11yTitle);
  menu.hidden = true;

  // Zoom, always in the header: − 100% +
  const zoom = el("div", "zoom");
  zoom.setAttribute("role", "group");
  zoom.dir = "ltr";
  let picked: Region = "editor";
  /** The area that zoom changes; the editor when the picked panel is hidden. */
  const region = (): Region => (regions[picked].hidden ? "editor" : picked);
  const size = () => settings[SIZE[region()]];
  const setSize = (step: -1 | 0 | 1) => { settings = { ...settings, [SIZE[region()]]: zoomed(size(), step) }; save(); };
  const pick = (e: Event) => {
    const hit = (Object.keys(regions) as Region[]).find((r) => e.target instanceof Node && regions[r].contains(e.target));
    if (hit && hit !== picked) { picked = hit; render(); }
  };
  document.addEventListener("pointerdown", pick, true);
  document.addEventListener("keydown", pick, true);
  const shown = new MutationObserver(() => render());
  for (const r of Object.values(regions)) shown.observe(r, { attributes: true, attributeFilter: ["hidden"] });
  const zoomButton = (cls: string, text: string, step: -1 | 0 | 1) => {
    const b = el("button", "btn " + cls, text);
    b.type = "button";
    b.onclick = () => setSize(step);
    return b;
  };
  const zoomOut = zoomButton("zoom-out", "−", -1);
  const zoomReset = zoomButton("zoom-reset", "", 0);
  const zoomIn = zoomButton("zoom-in", "+", 1);
  zoom.append(zoomOut, zoomReset, zoomIn);
  wrap.append(zoom, button, menu);

  /** A group of buttons of which one is chosen (radio buttons). */
  const group = <T extends string>(legend: string, options: [T, string, string?][], get: () => T, set: (v: T) => void) => {
    const fs = el("fieldset");
    fs.append(el("legend", "", legend));
    const row = el("div", "a11y-choices");
    row.setAttribute("role", "radiogroup");
    row.setAttribute("aria-label", legend);
    for (const [value, label, hint] of options) {
      const b = el("button", "a11y-choice", label);
      b.type = "button";
      b.setAttribute("role", "radio");
      b.dataset.value = value;
      if (hint) b.title = hint;
      b.setAttribute("aria-checked", String(get() === value));
      b.onclick = () => { set(value); save(); (menu.querySelector(`[data-value="${value}"]`) as HTMLElement | null)?.focus(); };
      row.append(b);
    }
    fs.append(row);
    return fs;
  };

  const render = () => {
    const at = region(), px = size(), percent = Math.round(px / DEFAULTS.codeSize * 100) + "%";
    for (const r of Object.keys(regions) as Region[]) regions[r].classList.toggle("zoom-target", r === at);
    const name = ar.zoomRegion[at];
    zoom.setAttribute("aria-label", `${ar.zoom}: ${name}`);
    zoomReset.textContent = percent;
    for (const [b, what] of [[zoomOut, ar.zoomOut], [zoomReset, ar.zoomReset], [zoomIn, ar.zoomIn]] as const) {
      b.title = `${what}: ${name}`;
      b.setAttribute("aria-label", b === zoomReset ? `${b.title} (${percent})` : b.title);
    }
    // aria-disabled, not disabled: the button keeps the keyboard focus at the last step.
    zoomOut.setAttribute("aria-disabled", String(px <= MIN));
    zoomIn.setAttribute("aria-disabled", String(px >= MAX));
    menu.replaceChildren();
    menu.append(el("strong", "", ar.a11yTitle));
    menu.append(group<ThemeChoice>(ar.a11yTheme, [
      ["auto", ar.a11yThemeAuto, ar.a11yThemeAutoHint], ["light", "☀ " + ar.a11yThemeLight], ["dark", "☾ " + ar.a11yThemeDark],
    ], () => settings.theme, (v) => { settings = { ...settings, theme: v }; }));
    menu.append(group<ContrastChoice>(ar.a11yContrast, [
      ["auto", ar.a11yThemeAuto, ar.a11yThemeAutoHint], ["normal", ar.a11yContrastNormal], ["high", "◑ " + ar.a11yContrastHigh],
    ], () => settings.contrast, (v) => { settings = { ...settings, contrast: v }; }));

    const fs = el("fieldset");
    fs.append(el("legend", "", `${ar.zoom}: ${name}`));
    const row = el("div", "a11y-size");
    const minus = el("button", "a11y-choice a11y-smaller", "A−");
    minus.type = "button";
    minus.title = zoomOut.title;
    minus.setAttribute("aria-label", zoomOut.title);
    minus.disabled = px <= MIN;
    const out = el("output", "", percent);
    out.setAttribute("aria-live", "polite");
    const plus = el("button", "a11y-choice a11y-bigger", "A+");
    plus.type = "button";
    plus.title = zoomIn.title;
    plus.setAttribute("aria-label", zoomIn.title);
    plus.disabled = px >= MAX;
    minus.onclick = () => { setSize(-1); menu.querySelector<HTMLElement>(".a11y-smaller")?.focus(); };
    plus.onclick = () => { setSize(1); menu.querySelector<HTMLElement>(".a11y-bigger")?.focus(); };
    row.append(minus, out, plus);
    fs.append(row);
    menu.append(fs);

    const foot = el("div", "a11y-foot");
    const reset = el("button", "btn a11y-reset", ar.a11yReset);
    reset.type = "button";
    reset.onclick = () => { settings = { ...DEFAULTS }; save(); menu.querySelector<HTMLElement>(".a11y-reset")?.focus(); };
    const close = el("button", "btn", ar.close);
    close.type = "button";
    close.onclick = () => toggle(false);
    foot.append(reset, close);
    menu.append(foot);
  };

  const toggle = (open = menu.hidden) => {
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    if (open) (menu.querySelector('[aria-checked="true"]') as HTMLElement | null)?.focus();
    else button.focus();
  };
  button.onclick = () => toggle();
  menu.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); toggle(false); } });
  document.addEventListener("pointerdown", (e) => { if (!menu.hidden && !wrap.contains(e.target as Node)) { menu.hidden = true; button.setAttribute("aria-expanded", "false"); } });
  render();
  return wrap;
}

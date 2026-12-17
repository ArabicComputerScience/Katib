// Windows that move: the project panel (files), the Lean panel (goals and
// messages) and the favourite symbols can be resized, undocked into floating windows that you drag
// anywhere and resize from a corner, hidden, and docked back. Dialogs
// (preview, questions, module map, open a project) move by their title.
//
// Docked layout: a grid of five columns, right to left in Arabic:
//   files | handle | editors | handle | goals
// The symbols are docked below the goals, in the same column, with a handle
// between the two. A floating or hidden panel gives its place back.
// The two editor panes of the split view also have a handle between them.
// Everything is remembered in localStorage ("katib.layout").
// On narrow screens (a phone) the old stacked layout stays as it was.

import { ar } from "../i18n";

export type PanelId = "files" | "goals" | "symbols";

export interface PanelSpec {
  id: PanelId;
  el: HTMLElement;
  title: string;
  /** Docked width in px. */
  width: number;
  min: number;
  /** Docked below this panel, in its column, instead of in a column of its own. */
  under?: PanelId;
  /** Hidden until the user shows it. */
  hidden?: boolean;
  /** Docked height in px, for a panel under another. */
  height?: number;
}

interface PanelState {
  width: number;
  height: number;
  hidden: boolean;
  floating: boolean;
  x: number; y: number; w: number; h: number;
}

interface Saved { panels: Partial<Record<PanelId, Partial<PanelState>>>; split?: number; version?: number }

/** 2: the symbols start hidden (0.3.9 saved them as shown for everyone). */
const VERSION = 2;

const KEY = "katib.layout";
const NARROW = "(max-width: 820px)";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

/** `v` kept between `lo` and `hi` (`lo` wins when the range is empty). */
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export class Layout {
  private state = new Map<PanelId, PanelState>();
  private specs = new Map<PanelId, PanelSpec>();
  private handles = new Map<PanelId, HTMLElement>();
  private buttons = new Map<PanelId, { float: HTMLButtonElement }>();
  private toggles = new Map<PanelId, HTMLButtonElement>();
  /** Share of the first editor pane in split view (0.15–0.85). */
  private split = 0.5;
  private narrow = window.matchMedia(NARROW);
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private body: HTMLElement, private editorArea: HTMLElement, specs: PanelSpec[],
              private onChange: () => void) {
    let saved: Saved = { panels: {} };
    try { saved = { panels: {}, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") }; } catch { /* first visit */ }
    if ((saved.version ?? 1) < VERSION) delete saved.panels?.symbols?.hidden;
    if (typeof saved.split === "number") this.split = clamp(saved.split, 0.15, 0.85);
    for (const s of specs) {
      this.specs.set(s.id, s);
      const p = saved.panels?.[s.id] ?? {};
      this.state.set(s.id, {
        width: typeof p.width === "number" ? p.width : s.width,
        height: typeof p.height === "number" ? p.height : s.height ?? 0,
        hidden: p.hidden ?? !!s.hidden, floating: !!p.floating,
        x: p.x ?? 80, y: p.y ?? 80, w: p.w ?? Math.max(s.width, 300), h: p.h ?? 420,
      });
      this.decorate(s);
    }
    this.splitHandle();
    window.addEventListener("resize", () => { this.keepOnScreen(); this.apply(); });
    this.narrow.addEventListener?.("change", () => this.apply());
    this.apply();
  }

  // ---- Building ---------------------------------------------------------

  /** A title bar (drag it to move the panel) with float/dock and hide buttons,
   *  and a handle between the panel and the editors. */
  private decorate(s: PanelSpec) {
    s.el.classList.add("movable-panel");
    s.el.dataset.panel = s.id;
    const bar = el("div", "panel-bar");
    bar.title = ar.panelDragHint;
    const title = el("span", "panel-title", s.title);
    const float = el("button", "panel-btn panel-float");
    float.type = "button";
    float.onclick = () => (this.get(s.id).floating ? this.dock(s.id) : this.float(s.id));
    const hide = el("button", "panel-btn panel-hide", "×");
    hide.type = "button";
    hide.title = ar.panelHide;
    hide.setAttribute("aria-label", ar.panelHide);
    hide.onclick = () => this.setHidden(s.id, true);
    bar.append(title, float, hide);
    s.el.prepend(bar);
    this.buttons.set(s.id, { float });
    bar.addEventListener("pointerdown", (e) => this.startMove(s.id, e));
    bar.addEventListener("dblclick", (e) => {
      if ((e.target as HTMLElement).closest("button")) return;
      if (this.get(s.id).floating) this.dock(s.id); else this.float(s.id);
    });
    s.el.addEventListener("pointerdown", () => this.raise(s.id), true);
    // Size of a floating panel, when the user drags its corner.
    new ResizeObserver(() => {
      const st = this.get(s.id);
      if (!st.floating || this.narrow.matches) return;
      const r = s.el.getBoundingClientRect();
      if (r.width && r.height && (Math.abs(r.width - st.w) > 1 || Math.abs(r.height - st.h) > 1)) {
        st.w = r.width; st.h = r.height;
        this.save();
      }
    }).observe(s.el);

    const handle = el("div", "splitter splitter-" + s.id);
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", s.under ? "horizontal" : "vertical");
    handle.tabIndex = 0;
    handle.title = ar.resizeHint;
    // The files panel sits before the editors (on the right in Arabic), the goals after them.
    if (s.id === "files") s.el.after(handle); else s.el.before(handle);
    this.handles.set(s.id, handle);
    handle.addEventListener("pointerdown", (e) => this.startResize(s.id, e));
    handle.addEventListener("dblclick", () => { Object.assign(this.get(s.id), { width: s.width, height: s.height ?? 0 }); this.apply(); this.save(); });
    handle.addEventListener("keydown", (e) => {
      if (s.under) {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        this.setHeight(s.id, this.get(s.id).height + (e.key === "ArrowUp" ? 24 : -24));
        return;
      }
      const rtl = getComputedStyle(this.body).direction === "rtl";
      const grow = s.id === "files" ? (rtl ? "ArrowLeft" : "ArrowRight") : (rtl ? "ArrowRight" : "ArrowLeft");
      const shrink = grow === "ArrowLeft" ? "ArrowRight" : "ArrowLeft";
      if (e.key !== grow && e.key !== shrink) return;
      e.preventDefault();
      this.setWidth(s.id, this.get(s.id).width + (e.key === grow ? 24 : -24));
    });
  }

  /** The handle between the two editor panes of the split view. */
  private splitHandle() {
    const panes = this.editorArea.querySelectorAll<HTMLElement>(".pane");
    if (panes.length !== 2) return;
    const handle = el("div", "splitter splitter-panes");
    handle.setAttribute("role", "separator");
    handle.setAttribute("aria-orientation", "vertical");
    handle.tabIndex = 0;
    handle.title = ar.resizeHint;
    panes[0].after(handle);
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      document.body.classList.add("resizing");
      const move = (ev: PointerEvent) => {
        const area = this.editorArea.getBoundingClientRect();
        // The first pane is on the right in a right-to-left page.
        const share = getComputedStyle(this.editorArea).direction === "rtl"
          ? (area.right - ev.clientX) / area.width : (ev.clientX - area.left) / area.width;
        this.split = clamp(share, 0.15, 0.85);
        this.applySplit();
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        document.body.classList.remove("resizing");
        this.save();
        this.onChange();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up, { once: true });
      handle.addEventListener("pointercancel", up, { once: true });
    });
    handle.addEventListener("dblclick", () => { this.split = 0.5; this.applySplit(); this.save(); this.onChange(); });
  }

  /** A button for the header that shows or hides a panel. */
  toggleButton(id: PanelId, label: string): HTMLButtonElement {
    const b = el("button", "btn panel-toggle", label);
    b.type = "button";
    b.onclick = () => this.setHidden(id, !this.get(id).hidden);
    this.toggles.set(id, b);
    this.apply();
    return b;
  }

  // ---- Actions ----------------------------------------------------------

  private get(id: PanelId): PanelState { return this.state.get(id)!; }

  setHidden(id: PanelId, hidden: boolean) {
    this.get(id).hidden = hidden;
    this.apply();
    this.save();
    if (!hidden) this.raise(id);
  }

  float(id: PanelId, at?: { x: number; y: number }) {
    const st = this.get(id);
    const r = this.specs.get(id)!.el.getBoundingClientRect();
    if (!st.floating && r.width) {
      // Start where the docked panel was, a little smaller.
      st.w = Math.max(this.specs.get(id)!.min, Math.min(r.width, 520));
      st.h = Math.max(240, Math.min(r.height - 40, 560));
      st.x = at?.x ?? r.left + 24;
      st.y = at?.y ?? r.top + 24;
    }
    st.floating = true;
    st.hidden = false;
    this.keepOnScreen();
    this.apply();
    this.raise(id);
    this.save();
  }

  dock(id: PanelId) {
    this.get(id).floating = false;
    this.apply();
    this.save();
  }

  /** Back to the first layout: every panel docked, default sizes, even split. */
  reset() {
    for (const [id, s] of this.specs) Object.assign(this.get(id), { width: s.width, height: s.height ?? 0, hidden: !!s.hidden, floating: false });
    this.split = 0.5;
    this.apply();
    this.save();
  }

  private setWidth(id: PanelId, w: number) {
    const s = this.specs.get(id)!;
    const others = [...this.specs.keys()].filter((o) => o !== id && !this.specs.get(o)!.under)
      .reduce((n, o) => n + (this.columnOpen(o) ? this.get(o).width : 0), 0);
    const max = Math.max(s.min, this.body.clientWidth - others - 260);
    this.get(id).width = Math.round(clamp(w, s.min, max));
    this.apply();
    this.save();
  }

  private setHeight(id: PanelId, h: number) {
    const max = Math.max(100, this.body.clientHeight - 140);
    this.get(id).height = Math.round(clamp(h, 100, max));
    this.apply();
    this.save();
  }

  /** The panels docked in the column of `id`: itself and those under it. */
  private inColumn(id: PanelId): PanelId[] {
    return [...this.specs.values()].filter((s) => (s.id === id || s.under === id) && this.docked(s.id)).map((s) => s.id);
  }
  private columnOpen(id: PanelId) { return this.inColumn(id).length > 0; }

  private docked(id: PanelId) { const st = this.get(id); return !st.hidden && !st.floating; }

  private raise(id: PanelId) {
    for (const [o, s] of this.specs) s.el.classList.toggle("on-top", o === id);
  }

  // ---- Dragging ---------------------------------------------------------

  private startResize(id: PanelId, e: PointerEvent) {
    if (e.button !== 0 || this.narrow.matches) return;
    e.preventDefault();
    const handle = this.handles.get(id)!;
    const under = this.specs.get(id)!.under;
    // When only the symbols are left in the goals' column, they give its width.
    const panel = this.specs.get(this.inColumn(id)[0] ?? id)!.el;
    handle.setPointerCapture(e.pointerId);
    document.body.classList.add("resizing");
    document.body.classList.toggle("resizing-rows", !!under);
    const move = (ev: PointerEvent) => {
      if (under) { this.setHeight(id, panel.getBoundingClientRect().bottom - ev.clientY); return; }
      const r = panel.getBoundingClientRect();
      const h = handle.getBoundingClientRect();
      // The handle is on one side of the panel: the width runs from the far side to the pointer.
      this.setWidth(id, h.left < r.left ? r.right - ev.clientX : ev.clientX - r.left);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      document.body.classList.remove("resizing", "resizing-rows");
      this.onChange();
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  }

  /** Drag a panel by its title bar. A docked panel comes loose after a short move. */
  private startMove(id: PanelId, e: PointerEvent) {
    if (e.button !== 0 || this.narrow.matches || (e.target as HTMLElement).closest("button")) return;
    const bar = e.currentTarget as HTMLElement;
    const panel = this.specs.get(id)!.el;
    const st = this.get(id);
    const start = { x: e.clientX, y: e.clientY };
    let offset = { x: e.clientX - st.x, y: e.clientY - st.y };
    let moving = st.floating;
    bar.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (!moving) {
        if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 8) return;
        const r = panel.getBoundingClientRect();
        this.float(id, { x: r.left + 8, y: r.top + 8 });
        offset = { x: Math.min(ev.clientX - st.x, st.w - 40), y: 12 };
        moving = true;
      }
      ev.preventDefault();
      st.x = ev.clientX - offset.x;
      st.y = ev.clientY - offset.y;
      this.keepOnScreen();
      this.placeFloating(id);
    };
    const up = () => {
      bar.removeEventListener("pointermove", move);
      document.body.classList.remove("resizing");
      if (moving) this.save();
    };
    document.body.classList.add("resizing");
    bar.addEventListener("pointermove", move);
    bar.addEventListener("pointerup", up, { once: true });
    bar.addEventListener("pointercancel", up, { once: true });
  }

  /** Floating panels never get lost: they stay within the window's width
   *  (so the buttons at both ends of the title bar stay reachable), and the
   *  title bar stays on the screen. */
  private keepOnScreen() {
    const vw = window.innerWidth, vh = window.innerHeight;
    for (const st of this.state.values()) {
      if (!st.floating) continue;
      st.w = Math.min(st.w, vw - 16);
      st.h = Math.min(st.h, vh - 16);
      st.x = clamp(st.x, 0, vw - st.w);
      st.y = clamp(st.y, 0, vh - 40);
    }
  }

  // ---- Drawing ----------------------------------------------------------

  private placeFloating(id: PanelId) {
    const st = this.get(id), s = this.specs.get(id)!.el.style;
    s.left = st.x + "px"; s.top = st.y + "px"; s.width = st.w + "px"; s.height = st.h + "px";
  }

  private applySplit() {
    this.editorArea.style.setProperty("--pane-a", String(this.split));
    this.editorArea.style.setProperty("--pane-b", String(1 - this.split));
  }

  apply() {
    for (const [id, spec] of this.specs) {
      const st = this.get(id);
      const docked = !st.hidden && !st.floating;
      if (spec.under) {
        // Alone in the column, it takes the whole height.
        const below = docked && this.docked(spec.under);
        this.body.style.setProperty(`--row-${id}`, below ? `min(${st.height}px, 60vh)` : "0px");
        this.body.style.setProperty(`--row-${id}-handle`, below ? "6px" : "0px");
        this.handles.get(id)!.hidden = !below;
        spec.el.classList.toggle("alone", docked && !below);
      } else {
        const open = this.columnOpen(id);
        this.body.style.setProperty(`--col-${id}`, open ? st.width + "px" : "0px");
        this.body.style.setProperty(`--col-${id}-handle`, open ? "6px" : "0px");
        this.handles.get(id)!.hidden = !open;
      }
      spec.el.hidden = st.hidden;
      spec.el.classList.toggle("floating", st.floating);
      if (st.floating) this.placeFloating(id);
      else for (const p of ["left", "top", "width", "height"] as const) spec.el.style[p] = "";
      const b = this.buttons.get(id)!.float;
      b.textContent = st.floating ? "⇲" : "⧉";
      b.title = st.floating ? ar.panelDock : ar.panelFloat;
      b.setAttribute("aria-label", b.title);
      const t = this.toggles.get(id);
      if (t) { t.classList.toggle("off", st.hidden); t.setAttribute("aria-pressed", String(!st.hidden)); }
    }
    this.applySplit();
    this.onChange();
  }

  private save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const panels: Saved["panels"] = {};
      for (const [id, st] of this.state) panels[id] = { ...st };
      localStorage.setItem(KEY, JSON.stringify({ panels, split: this.split, version: VERSION }));
    }, 150);
  }
}

/** Dialogs move by their title: drag `.graph-head` (or a dialog's first
 *  heading) and the window follows. One listener serves every dialog. */
export function movableDialogs() {
  document.addEventListener("pointerdown", (e) => {
    const target = e.target as HTMLElement;
    if (e.button !== 0 || target.closest("button, input, select, a, textarea")) return;
    const handle = target.closest<HTMLElement>(".graph-head, .ask-box > h2, .dialog-head");
    const box = handle?.closest<HTMLElement>(".graph-box");
    if (!handle || !box) return;
    e.preventDefault();
    const start = { x: e.clientX, y: e.clientY };
    const was = { x: Number(box.dataset.dx ?? 0), y: Number(box.dataset.dy ?? 0) };
    const r0 = box.getBoundingClientRect();
    handle.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      // Where the box would be, kept so that its title stays on the screen.
      const left = clamp(r0.left + ev.clientX - start.x, 80 - r0.width, window.innerWidth - 80);
      const top = clamp(r0.top + ev.clientY - start.y, 0, window.innerHeight - 40);
      const dx = was.x + left - r0.left, dy = was.y + top - r0.top;
      box.dataset.dx = String(dx);
      box.dataset.dy = String(dy);
      box.style.translate = `${dx}px ${dy}px`;
    };
    const up = () => handle.removeEventListener("pointermove", move);
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up, { once: true });
    handle.addEventListener("pointercancel", up, { once: true });
  });
}

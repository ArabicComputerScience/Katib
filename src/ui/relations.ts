// How the open file relates to the rest of the project: what it imports,
// which files import it, and a map of all the project's modules.

import { layers, type ProjectGraph } from "../project/imports";
import { ar } from "../i18n";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function ltr(text: string) {
  const b = el("bdi", "", text);
  b.setAttribute("dir", "ltr");
  return b;
}

export class RelationsPanel {
  readonly dom = el("section", "relations");
  private body = el("div", "relations-body");

  constructor(private onOpen: (file: string) => void, private onGraph: () => void) {
    const head = el("div", "relations-head");
    const graphBtn = el("button", "btn small graph-btn", ar.showGraph);
    graphBtn.onclick = () => this.onGraph();
    head.append(el("h2", "", ar.relations), graphBtn);
    this.dom.append(head, this.body);
  }

  show(graph: ProjectGraph | null, file: string | null) {
    this.body.replaceChildren();
    if (!graph || !file || !graph.imports.has(file)) {
      this.body.append(el("p", "muted", ar.relationsNone));
      return;
    }
    const mod = graph.moduleOf.get(file);
    if (mod) {
      const p = el("p", "relations-module");
      p.append(el("span", "muted", ar.moduleName + " "), ltr(mod));
      this.body.append(p);
    }
    const list = (title: string, items: Array<{ label: string; file: string | null }>, empty: string, cls: string) => {
      this.body.append(el("h3", "", title));
      if (!items.length) { this.body.append(el("p", "muted", empty)); return; }
      const ul = el("ul", "relations-list " + cls);
      for (const it of items) {
        const li = el("li");
        if (it.file) {
          const b = el("button", "link-btn");
          b.dataset.path = it.file;
          b.title = it.file;
          b.append(ltr(it.label));
          b.onclick = () => this.onOpen(it.file!);
          li.append(b);
        } else {
          li.className = "external";
          li.append(ltr(it.label), el("span", "muted", " · " + ar.outside));
        }
        ul.append(li);
      }
      this.body.append(ul);
    };
    list(ar.imports, (graph.imports.get(file) ?? []).map((e) => ({ label: e.module, file: e.file })), ar.noImports, "imports");
    list(ar.importedBy, (graph.importedBy.get(file) ?? []).map((f) => ({ label: graph.moduleOf.get(f) ?? f, file: f })),
      ar.noImporters, "imported-by");
  }
}

/** A window with every module of the project, drawn in layers: modules that
 *  import nothing from the project on top, the files that use them below. */
export function showGraph(graph: ProjectGraph, active: string | null, onOpen: (file: string) => void) {
  document.querySelector(".graph-dialog")?.remove();
  const dialog = el("div", "graph-dialog");
  dialog.setAttribute("role", "dialog");
  const box = el("div", "graph-box");
  const head = el("div", "graph-head");
  const close = el("button", "btn", ar.close);
  close.onclick = () => dialog.remove();
  head.append(el("h2", "", ar.graphTitle), close);
  box.append(head);

  const rows = layers(graph);
  const label = (f: string) => graph.moduleOf.get(f) ?? f;
  const W = 190, H = 34, GX = 24, GY = 56, PAD = 20;
  const width = Math.max(...rows.map((r) => r.length), 1) * (W + GX) - GX + 2 * PAD;
  const height = rows.length * (H + GY) - GY + 2 * PAD;
  const pos = new Map<string, { x: number; y: number }>();
  rows.forEach((row, i) => {
    const rowW = row.length * (W + GX) - GX;
    row.forEach((f, j) => pos.set(f, { x: (width - rowW) / 2 + j * (W + GX), y: PAD + i * (H + GY) }));
  });
  const NS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", `0 0 ${width} ${height}`);
  svg.setAttribute("width", String(width));
  svg.setAttribute("height", String(height));
  svg.setAttribute("direction", "ltr");
  svg.classList.add("graph-svg");
  const defs = document.createElementNS(NS, "defs");
  defs.innerHTML = '<marker id="katib-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="currentColor"/></marker>';
  svg.append(defs);
  const near = new Set<string>();
  if (active) {
    for (const e of graph.imports.get(active) ?? []) if (e.file) near.add(e.file);
    for (const f of graph.importedBy.get(active) ?? []) near.add(f);
  }
  // Arrows: from a file to each project file it imports.
  for (const [f, edges] of graph.imports) {
    const a = pos.get(f);
    if (!a) continue;
    for (const e of edges) {
      const b = e.file && pos.get(e.file);
      if (!b || e.file === f) continue;
      const line = document.createElementNS(NS, "path");
      const x1 = a.x + W / 2, y1 = a.y, x2 = b.x + W / 2, y2 = b.y + H;
      line.setAttribute("d", `M${x1},${y1} C${x1},${y1 - GY / 2} ${x2},${y2 + GY / 2} ${x2},${y2 + 2}`);
      line.setAttribute("class", "graph-edge" + (f === active || e.file === active ? " hot" : ""));
      line.setAttribute("marker-end", "url(#katib-arrow)");
      svg.append(line);
    }
  }
  for (const [f, p] of pos) {
    const g = document.createElementNS(NS, "g");
    g.setAttribute("class", "graph-node" + (f === active ? " active" : near.has(f) ? " near" : ""));
    g.setAttribute("tabindex", "0");
    g.dataset.path = f;
    const rect = document.createElementNS(NS, "rect");
    rect.setAttribute("x", String(p.x)); rect.setAttribute("y", String(p.y));
    rect.setAttribute("width", String(W)); rect.setAttribute("height", String(H));
    rect.setAttribute("rx", "7");
    const text = document.createElementNS(NS, "text");
    text.setAttribute("x", String(p.x + W / 2)); text.setAttribute("y", String(p.y + H / 2 + 5));
    text.setAttribute("text-anchor", "middle");
    const name = label(f);
    text.textContent = name.length > 26 ? name.slice(0, 25) + "…" : name;
    const title = document.createElementNS(NS, "title");
    title.textContent = f;
    g.append(title, rect, text);
    const open = () => { dialog.remove(); onOpen(f); };
    g.addEventListener("click", open);
    g.addEventListener("keydown", (ev) => { if ((ev as KeyboardEvent).key === "Enter") open(); });
    svg.append(g);
  }
  const scroller = el("div", "graph-scroll");
  scroller.append(svg);
  box.append(scroller, el("p", "muted graph-note", ar.graphNote));
  dialog.append(box);
  dialog.addEventListener("click", (ev) => { if (ev.target === dialog) dialog.remove(); });
  dialog.addEventListener("keydown", (ev) => { if (ev.key === "Escape") dialog.remove(); });
  document.body.append(dialog);
  close.focus();
}

// The goals panel: what Lean knows at the cursor, laid out right to left.
//
// Lean sends goals as plain text, e.g.
//     case succ
//     k : ℕ
//     ih : 0 + k = k
//     ⊢ 0 + (k + 1) = k + 1
// Each row is shown with the names on the right and the Lean expression
// as a left-to-right isolate on the left, so the math never flips.
// This is the plain-text panel of phase 1; phase 2 swaps in Lean's
// interactive infoview with clickable subexpressions.

import type { Diagnostic } from "@codemirror/lint";
import { ar } from "../i18n";
import type { PlainGoal, PlainTermGoal } from "../lsp/lean";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function expr(text: string) {
  const e = el("bdi", "expr", text);
  e.setAttribute("dir", "ltr");
  return e;
}

interface Row { kind: "case" | "hyp" | "target"; names?: string; text: string }

/** Split one goal into rows. Continuation lines (indented) join the row above. */
export function parseGoal(goal: string): Row[] {
  const rows: Row[] = [];
  for (const raw of goal.split("\n")) {
    if (!raw.trim()) continue;
    if (/^\s/.test(raw) && rows.length) {
      rows[rows.length - 1].text += "\n" + raw;
      continue;
    }
    if (raw.startsWith("case ")) rows.push({ kind: "case", text: raw.slice(5) });
    else if (raw.startsWith("⊢")) rows.push({ kind: "target", text: raw.slice(1).trim() });
    else {
      const at = raw.indexOf(" : ");
      if (at > 0) rows.push({ kind: "hyp", names: raw.slice(0, at), text: raw.slice(at + 3) });
      else rows.push({ kind: "hyp", text: raw });
    }
  }
  return rows;
}

function renderGoal(goal: string, index: number, count: number) {
  const box = el("div", "goal");
  box.append(el("div", "goal-title", ar.goalN(index + 1, count)));
  for (const row of parseGoal(goal)) {
    const line = el("div", "goal-row " + row.kind);
    if (row.kind === "case") {
      line.append(el("span", "case-label", ar.caseLabel + " "), expr(row.text));
    } else if (row.kind === "target") {
      line.append(el("span", "turnstile", "⊢"), expr(row.text));
    } else {
      if (row.names !== undefined) line.append(expr(row.names), el("span", "colon", ":"));
      line.append(expr(row.text));
    }
    box.append(line);
  }
  return box;
}

const severityLabel: Record<string, string> = {
  error: ar.error, warning: ar.warning, info: ar.info, hint: ar.hint,
};

export class GoalsPanel {
  readonly dom: HTMLElement;
  private goalsBox: HTMLElement;
  private termBox: HTMLElement;
  private msgBox: HTMLElement;

  /** Goal rows follow the file's direction: right to left in an Arabic
   *  file, left to right in a plain Lean file. Labels stay Arabic. */
  setCodeDirection(dir: "rtl" | "ltr") {
    this.dom.dataset.codeDir = dir;
  }

  constructor() {
    this.dom = el("aside", "goals-panel");
    this.dom.setAttribute("aria-label", ar.goals);
    const section = (title: string) => {
      const s = el("section", "panel-section");
      s.append(el("h2", "", title));
      const body = el("div", "section-body");
      s.append(body);
      this.dom.append(s);
      return body;
    };
    this.goalsBox = section(ar.goals);
    this.termBox = section(ar.expectedType);
    this.msgBox = section(ar.messages);
    this.show(null, null, []);
  }

  setLoading() { this.dom.classList.add("loading"); }

  show(goal: PlainGoal | null, term: PlainTermGoal | null, messages: Diagnostic[]) {
    this.dom.classList.remove("loading");
    this.goalsBox.replaceChildren();
    if (!goal) this.goalsBox.append(el("p", "muted", ar.noGoalsHere));
    else if (!goal.goals.length) this.goalsBox.append(el("p", "no-goals", ar.noGoals + " 🎉"));
    else goal.goals.forEach((g, i) => this.goalsBox.append(renderGoal(g, i, goal.goals.length)));

    this.termBox.replaceChildren();
    if (term?.goal) this.termBox.append(renderGoal(term.goal, 0, 1));
    else this.termBox.append(el("p", "muted", "—"));
    this.termBox.querySelector(".goal-title")?.remove();

    this.msgBox.replaceChildren();
    if (!messages.length) this.msgBox.append(el("p", "muted", ar.noMessages));
    for (const d of messages) {
      const m = el("div", "message " + d.severity);
      m.append(el("span", "severity", severityLabel[d.severity] ?? d.severity));
      const text = el("pre", "message-text", d.message);
      text.setAttribute("dir", "auto");
      m.append(text);
      this.msgBox.append(m);
    }
  }
}

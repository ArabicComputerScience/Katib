// Lean's common messages in Arabic (src/lsp/messages.ts), on the real texts of Lean 4.36.
import { test } from "node:test";
import assert from "node:assert/strict";
import { arabicMessage } from "../../src/lsp/messages";

test("messages: names, types and instances", () => {
  assert.equal(arabicMessage("`«ف»` has already been declared"), "`«ف»` معرّف من قبل");
  assert.equal(arabicMessage("Function expected at\n  3\nbut this term has type\n  ?m.3\n\nNote: Expected a function because this term is being applied to the argument\n  4"),
    "المتوقع دالة عند\n  3\nلكن نوع هذا الحد\n  ?m.3\n\nملاحظة: المتوقع دالة لأن هذا الحد يُعطى المعامل\n  4");
  assert.equal(arabicMessage("Application type mismatch: The argument\n  \"ا\"\nhas type\n  نص\nbut is expected to have type\n  عدد\nin the application\n  «مربع» \"ا\""),
    "نوع المعامل لا يناسب الدالة. المعامل\n  \"ا\"\nنوعه\n  نص\nوالنوع المتوقع\n  عدد\nفي التطبيق\n  «مربع» \"ا\"");
  assert.equal(arabicMessage("failed to synthesize instance of type class\n  «صنف_الجمع_المتباين» (قائمة عدد) عدد ?m.1\n\nHint: Type class instance resolution failures can be inspected with the `set_option trace.Meta.synthInstance true` command."),
    "لم يجد Lean مثيلًا للصنف\n  «صنف_الجمع_المتباين» (قائمة عدد) عدد ?m.1\n\nتلميح: لترى كيف بحث Lean عن المثيل، اكتب `set_option trace.Meta.synthInstance true`.");
});

test("messages: proofs", () => {
  assert.equal(arabicMessage("unsolved goals\ncase left\n⊢ أ + 0 = أ"), "أهداف لم تُبرهن بعد:\ncase left\n⊢ أ + 0 = أ");
  assert.equal(arabicMessage("declaration uses `sorry`"), "التعريف فيه `sorry`: ما زال ناقصًا");
  assert.equal(arabicMessage("simp_all made no progress"), "لم يغيّر `simp_all` شيئًا");
  assert.equal(arabicMessage("Tactic `decide` proved that the proposition\n  5 < 3\nis false"),
    "أثبت `decide` أن العبارة\n  5 < 3\nخاطئة");
  assert.equal(arabicMessage("No goals to be solved"), "لا هدف باقيًا ليُبرهن");
});

test("messages: what is not in the list stays as it is", () => {
  assert.equal(arabicMessage("some new message of Lean"), "some new message of Lean");
  assert.equal(arabicMessage("صحيح"), "صحيح");
});

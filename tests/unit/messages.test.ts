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

test("messages: writing, and an instance whose type is not known yet", () => {
  assert.equal(arabicMessage("expected command"), "المتوقع هنا بداية أمر، مثل `عرف` أو `قيم` أو `مبرهنة`");
  assert.equal(arabicMessage("expected اسم عربي"), "المتوقع هنا: اسم عربي");
  assert.equal(arabicMessage("unexpected end of input; expected ']'"), "انتهى النص قبل أن يكتمل الأمر؛ والمتوقع ']'");
  assert.equal(arabicMessage("unexpected token ')'; expected term"), "رمز غير متوقع: ')'؛ والمتوقع هنا حد: قيمة أو تعبير");
  const stuck = arabicMessage("typeclass instance problem is stuck\n  «موناد_حالة» ?m.4 ?m.5\n\nNote: Lean will not try to resolve this typeclass instance problem because the second type argument to `«موناد_حالة»` is a metavariable. This argument must be fully determined before Lean will try to resolve the typeclass.\n\nHint: Adding type annotations and supplying implicit arguments to functions can give Lean more information for typeclass resolution. For example, if you have a variable `x` that you intend to be a `Nat`, but Lean reports it as having an unresolved type like `?m`, replacing `x` with `(x : Nat)` can get typeclass resolution un-stuck.");
  assert.equal(stuck, "لم يبحث Lean عن المثيل بعد: في نوعه مجهول\n  «موناد_حالة» ?m.4 ?m.5\n\nملاحظة: لن يبحث Lean عن هذا المثيل لأن معامل النوع الثاني في `«موناد_حالة»` مجهول بعد. يجب أن يُعرف هذا المعامل قبل أن يبحث Lean عن المثيل.\n\nتلميح: اكتب الأنواع، وأعط الدوال معاملاتها الضمنية، فيعرف Lean أكثر عند البحث عن المثيل. مثلًا: إذا أردت أن يكون `س` عددًا، وأظهر Lean نوعه مجهولًا مثل `?m`، فاكتب `(س : عدد)` مكان `س`.");
});

test("messages: a value that قيم cannot show, and a function", () => {
  assert.equal(arabicMessage("Could not synthesize a `ToExpr`, `Repr`, or `ToString` instance for type\n  عدد → عدد"),
    "لا يعرف `قيم` كيف يعرض قيمة من هذا النوع (لا تمثيل له، ولا `إلى_نص`):\n  عدد → عدد\n\nتلميح: هذه دالة، والدالة لا تُعرض. أعطها معاملاتها لترى النتيجة، مثل `قيم مربع 5`.");
  assert.equal(arabicMessage("Could not synthesize a `ToExpr`, `Repr`, or `ToString` instance for type\n  نقطة"),
    "لا يعرف `قيم` كيف يعرض قيمة من هذا النوع (لا تمثيل له، ولا `إلى_نص`):\n  نقطة");
});

test("messages: a function that does not end", () => {
  const en = "fail to show termination for\n  الاصغر\nwith errors\nfailed to infer structural recursion:\n" +
    "Not considering parameter س of الاصغر:\n  it is unchanged in the recursive calls\n" +
    "Not considering parameter ص of الاصغر:\n  it is unchanged in the recursive calls\n" +
    "no parameters suitable for structural recursion\n\n" +
    "well-founded recursion cannot be used, `الاصغر` does not take any (non-fixed) arguments";
  assert.equal(arabicMessage(en), "تعذّر إثبات أن الدالة تنتهي:\n  الاصغر\nوالأسباب:\n" +
    "لم يجد Lean معاملًا يصغر في كل استدعاء (عودية بنيوية):\n" +
    "لم يُعتمد المعامل س في الاصغر:\n  لا يتغير في الاستدعاءات العودية\n" +
    "لم يُعتمد المعامل ص في الاصغر:\n  لا يتغير في الاستدعاءات العودية\n" +
    "لا معامل يصلح للعودية البنيوية\n\n" +
    "ولا تصلح العودية المؤسسة جيدًا، لأن `الاصغر` لا تأخذ معاملًا يتغير.\n\n" +
    "تلميح: الدالة تستدعي نفسها بالمعاملات نفسها، فلن تنتهي أبدًا. غيّر معاملًا في كل استدعاء حتى يصل إلى حالة تنتهي فيها، مثل `ن - 1` حتى `0`.");
  assert.equal(arabicMessage("Cannot use parameter «ن»:\n  failed to eliminate recursive application\n    «ل» («ن» + 1)"),
    "لا يصلح المعامل «ن»:\n  لم يُثبت أن هذا الاستدعاء أصغر\n    «ل» («ن» + 1)");
});

test("messages: what is not in the list stays as it is", () => {
  assert.equal(arabicMessage("some new message of Lean"), "some new message of Lean");
  assert.equal(arabicMessage("صحيح"), "صحيح");
});

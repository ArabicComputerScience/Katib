// Lean's messages in Arabic, for AlBurhan files.
//
// Lean writes its messages in English and has no way to translate them, so
// Katib translates the phrases of the most common ones before showing them
// (src/lsp/lean.ts). The rest of a message stays as it is: the terms, types
// and goals in it are Lean's, already with Arabic names. A phrase that is
// not in the list stays in English.
//
// The phrases are tried in order, so a longer phrase comes before a shorter
// one that it contains.

const PHRASES: [string, string][] = [
  // names
  ["Unknown identifier ", "اسم غير معروف: "],
  ["Unknown constant ", "ثابت غير معروف: "],
  [" has already been declared", " معرّف من قبل"],
  ["Variable name ", "المتغير "],
  [" is not explicitly referenced.", " غير مستعمل."],
  ["Hint: The binding can be removed (if unused) or named `_` (if used implicitly). Alternatively, prefix the name with `_` to silence this warning:", "تلميح: احذفه، أو سمّه `_`، أو ابدأ اسمه بـ `_` فيسكت هذا التنبيه:"],
  ["Note: This linter can be disabled with `set_option linter.unusedVariables false`", "ملاحظة: لإيقاف هذا التنبيه اكتب `set_option linter.unusedVariables false`"],
  [" has been deprecated: ", " اسم قديم: "],
  [" has been deprecated", " اسم قديم"],
  // types
  ["Application type mismatch: The argument", "نوع المعامل لا يناسب الدالة. المعامل"],
  ["Type mismatch", "الأنواع لا تتطابق:"],
  ["\nhas type\n", "\nنوعه\n"],
  ["\nbut is expected to have type\n", "\nوالنوع المتوقع\n"],
  ["\nin the application\n", "\nفي التطبيق\n"],
  ["Function expected at", "المتوقع دالة عند"],
  ["\nbut this term has type\n", "\nلكن نوع هذا الحد\n"],
  ["Note: Expected a function because this term is being applied to the argument", "ملاحظة: المتوقع دالة لأن هذا الحد يُعطى المعامل"],
  // instances
  ["failed to synthesize instance of type class", "لم يجد Lean مثيلًا للصنف"],
  ["failed to synthesize", "لم يجد Lean مثيلًا لـ"],
  ["numerals are polymorphic in Lean, but the numeral ", "العدد في Lean يصلح لأنواع كثيرة، لكن العدد "],
  [" cannot be used in a context where the expected type is", " لا يصلح هنا، والنوع المتوقع"],
  ["due to the absence of the instance above", "لأن المثيل أعلاه غير موجود"],
  ["Hint: Type class instance resolution failures can be inspected with the `set_option trace.Meta.synthInstance true` command.", "تلميح: لترى كيف بحث Lean عن المثيل، اكتب `set_option trace.Meta.synthInstance true`."],
  ["Hint: Additional diagnostic information may be available using the `set_option diagnostics true` command.", "تلميح: لمعلومات أكثر، اكتب `set_option diagnostics true`."],
  // proofs
  ["unsolved goals", "أهداف لم تُبرهن بعد:"],
  ["No goals to be solved", "لا هدف باقيًا ليُبرهن"],
  ["declaration uses `sorry`", "التعريف فيه `sorry`: ما زال ناقصًا"],
  ["declaration uses 'sorry'", "التعريف فيه `sorry`: ما زال ناقصًا"],
  ["Tactic `rfl` failed: The left-hand side", "فشل `rfl`: الطرف الأول"],
  ["\nis not definitionally equal to the right-hand side\n", "\nلا يساوي بالتعريف الطرف الثاني\n"],
  ["Tactic `decide` proved that the proposition", "أثبت `decide` أن العبارة"],
  ["\nis false", "\nخاطئة"],
  ["omega could not prove the goal:", "لم يستطع `omega` (بالحساب) إثبات الهدف:"],
  ["a possible counterexample may satisfy the constraints", "مثال مضاد ممكن يحقق الشروط"],
  ["\nwhere\n", "\nحيث\n"],
  ["Missing cases:", "حالات ناقصة:"],
  ["fail to show termination for", "تعذّر إثبات أن الدالة تنتهي:"],
  ["\nwith errors\n", "\nوالأسباب:\n"],
  ["failed to prove termination, possible solutions:", "تعذّر إثبات الانتهاء. حلول ممكنة:"],
  // an instance whose type is not known yet
  ["typeclass instance problem is stuck", "لم يبحث Lean عن المثيل بعد: في نوعه مجهول"],
  ["Note: Lean will not try to resolve this typeclass instance problem because the ", "ملاحظة: لن يبحث Lean عن هذا المثيل لأن "],
  ["first type argument to `", "معامل النوع الأول في `"],
  ["second type argument to `", "معامل النوع الثاني في `"],
  ["third type argument to `", "معامل النوع الثالث في `"],
  ["type argument to `", "معامل النوع في `"],
  ["` is a metavariable. This argument must be fully determined before Lean will try to resolve the typeclass.",
    "` مجهول بعد. يجب أن يُعرف هذا المعامل قبل أن يبحث Lean عن المثيل."],
  ["Hint: Adding type annotations and supplying implicit arguments to functions can give Lean more information for typeclass resolution. For example, if you have a variable `x` that you intend to be a `Nat`, but Lean reports it as having an unresolved type like `?m`, replacing `x` with `(x : Nat)` can get typeclass resolution un-stuck.",
    "تلميح: اكتب الأنواع، وأعط الدوال معاملاتها الضمنية، فيعرف Lean أكثر عند البحث عن المثيل. مثلًا: إذا أردت أن يكون `س` عددًا، وأظهر Lean نوعه مجهولًا مثل `?m`، فاكتب `(س : عدد)` مكان `س`."],
  // termination: the details
  ["failed to infer structural recursion:", "لم يجد Lean معاملًا يصغر في كل استدعاء (عودية بنيوية):"],
  ["it is unchanged in the recursive calls", "لا يتغير في الاستدعاءات العودية"],
  ["no parameters suitable for structural recursion", "لا معامل يصلح للعودية البنيوية"],
  ["failed to eliminate recursive application", "لم يُثبت أن هذا الاستدعاء أصغر"],
  ["- Use `have`-expressions to prove the remaining goals", "- استعمل `لدينا` لتبرهن الأهداف الباقية"],
  ["- Use `termination_by` to specify a different well-founded relation", "- استعمل `ينتهي_ب` لتعطي مقدارًا يصغر في كل استدعاء"],
  ["- Use `decreasing_by` to specify your own tactic for discharging this kind of goal", "- استعمل `يتناقص_ب` لتبرهن بنفسك أنه يصغر"],
  // evaluation
  ["Could not synthesize a `ToExpr`, `Repr`, or `ToString` instance for type",
    "لا يعرف `قيم` كيف يعرض قيمة من هذا النوع (لا تمثيل له، ولا `إلى_نص`):"],
  ["Aborting evaluation since the expression depends on the 'sorry' axiom, which can lead to runtime instability and crashes.", "لم يُحسب التعبير لأنه يعتمد على `sorry`، وحسابه قد يوقف البرنامج."],
  ["To attempt to evaluate anyway despite the risks, use the '#eval!' command.", "لتحسبه رغم ذلك، استعمل `#eval!`."],
  ["cannot evaluate code because ", "لا يمكن حساب الشيفرة لأن "],
  // writing (the parser)
  ["unexpected end of input", "انتهى النص قبل أن يكتمل الأمر"],
  ["unexpected token ", "رمز غير متوقع: "],
  ["expected command", "المتوقع هنا بداية أمر، مثل `عرف` أو `قيم` أو `مبرهنة`"],
  ["expected term", "المتوقع هنا حد: قيمة أو تعبير"],
  ["; expected ", "؛ والمتوقع "],
  ["; المتوقع هنا", "؛ والمتوقع هنا"],
  [" uses 'sorry' and/or contains errors", " فيه `sorry` أو أخطاء"]
];

/** `قيم مربع`: a function has no value to show, only a result once it has its arguments. */
const NOT_SHOWN = "لا يعرف `قيم` كيف يعرض قيمة من هذا النوع";
const FUNCTION_HINT = "\n\nتلميح: هذه دالة، والدالة لا تُعرض. أعطها معاملاتها لترى النتيجة، مثل `قيم مربع 5`.";

/** A function that calls itself with the same arguments would never end. */
const SAME_ARGUMENTS_HINT = "\n\nتلميح: الدالة تستدعي نفسها بالمعاملات نفسها، فلن تنتهي أبدًا. " +
  "غيّر معاملًا في كل استدعاء حتى يصل إلى حالة تنتهي فيها، مثل `ن - 1` حتى `0`.";

/** The message in Arabic, as far as its phrases are known. */
export function arabicMessage(text: string): string {
  let s = text;
  for (const [en, ar] of PHRASES) s = s.split(en).join(ar);
  s = s.replace(/^Not considering parameter (.+) of (.+):$/gm, "لم يُعتمد المعامل $1 في $2:")
    .replace(/^Cannot use parameter (.+):$/gm, "لا يصلح المعامل $1:")
    .replace(/^well-founded recursion cannot be used, (.+) does not take any \(non-fixed\) arguments$/gm,
      "ولا تصلح العودية المؤسسة جيدًا، لأن $1 لا تأخذ معاملًا يتغير." + SAME_ARGUMENTS_HINT);
  if (s.startsWith(NOT_SHOWN) && /[→←⟵]/.test(s.split("\n")[1] ?? "")) s += FUNCTION_HINT;
  // `simp made no progress`, `simp_all made no progress`…
  return s.replace(/^(\S+) made no progress$/gm, "لم يغيّر `$1` شيئًا")
    // `expected اسم عربي`, `expected ']'`
    .replace(/^expected /gm, "المتوقع هنا: ");
}

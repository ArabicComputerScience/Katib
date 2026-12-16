/-! # صيغة البرهان

كل كلمة عربية في هذا المشروع معرّفة هنا بماكرو فوق Lean العادي.
كاتب يقرأ هذه السطور ويتعلّم منها الكلمات المفتاحية للتلوين والإكمال.
لتغيير كلمة: غيّرها هنا، واترك القديمة ماكرو آخر (اسمًا قديمًا) حتى لا ينكسر شيء.

ملاحظة: الأسماء العربية في Lean تُكتب بين « و ». -/

/-- تعريف: `عرف «س» := 5` تعني `def «س» := 5`. -/
macro "عرف " n:ident " := " v:term : command => `(def $n := $v)

/-- تعريف بنوع: `عرف «س» : Nat := 5`. -/
macro "عرف " n:ident " : " t:term " := " v:term : command => `(def $n : $t := $v)

/-- دالة بمعامل: `دالة «ضعف» («ن» : Nat) : Nat := «ن» + «ن»`. -/
macro "دالة " n:ident b:bracketedBinder* " : " t:term " := " v:term : command =>
  `(def $n $b* : $t := $v)

/-- `قيم ه` تعني `#eval ه`. -/
macro "قيم " e:term : command => `(#eval $e)

/-- `تحقق ه` تعني `#check ه`. -/
macro "تحقق " e:term : command => `(#check $e)

/-- مبرهنة: `مبرهنة «م» : ق البرهان تكتيكات`. -/
syntax "مبرهنة " ident bracketedBinder* " : " term " البرهان " tacticSeq : command
macro_rules
  | `(مبرهنة $n $b* : $t البرهان $tacs) => `(theorem $n $b* : $t := by $tacs)

/-- اذا ... فان ... والا ... -/
syntax:lead "اذا " term " فان " term " والا " term : term
macro_rules
  | `(اذا $c فان $a والا $b) => `(if $c then $a else $b)

/-- صح وخطأ. -/
macro "صح" : term => `(true)
macro "خطأ" : term => `(false)

/-! ## تكتيكات -/

/- أول كلمة في التكتيك يقرؤها Lean اسمًا عاديًا، والحروف العربية ليست من حروف
الأسماء في Lean العادي. لذلك نسجل كلمات التكتيكات هنا أولًا. عندما تضيف تكتيكًا
جديدًا أضف كلمته هنا أيضًا. -/
declare_syntax_cat arabic_tactic_word
syntax "بالانعكاس" : arabic_tactic_word
syntax "بالتبسيط" : arabic_tactic_word
syntax "بالحساب" : arabic_tactic_word
syntax "افتح" : arabic_tactic_word
syntax "قدم" : arabic_tactic_word

/-- `بالانعكاس` تعني `rfl`. -/
macro "بالانعكاس" : tactic => `(tactic| rfl)

/-- `بالتبسيط` تعني `simp`. -/
macro "بالتبسيط" : tactic => `(tactic| simp)

/-- `بالحساب` تعني `omega`. -/
macro "بالحساب" : tactic => `(tactic| omega)

/-- `افتح «د»` تعني `unfold «د»`. -/
macro "افتح " n:ident : tactic => `(tactic| unfold $n)

/-- `قدم ه` تعني `exact ه`. -/
macro "قدم " e:term : tactic => `(tactic| exact $e)

/-! # أمثلة أولى

ملاحظة: الأسماء العربية في Lean العادي تُكتب بين « و ». -/

notation "ℕ" => Nat

/-- دالة الجمع -/
def «مجموع» (a b : ℕ) : ℕ := a + b

-- برهان بسيط: إضافة الصفر لا تغيّر العدد
theorem «جمع_صفر» (n : ℕ) : n + 0 = n := by
  simp

-- ضع المؤشر داخل البرهان لترى الأهداف
theorem «صفر_زائد» (n : ℕ) : 0 + n = n := by
  induction n with
  | zero => rfl
  | succ k ih => omega

example (p q : Prop) (hp : p) (hq : q) : p ∧ q := by
  constructor
  · exact hp
  · exact hq

-- تمرين: أكمل البرهان مكان sorry
theorem «تمرين» (a b : ℕ) : a + b = b + a := by
  sorry

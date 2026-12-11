-- سطور اختبار الاتجاه: كل سطر يمزج العربية واللاتينية والرياضيات
نظرية «جمع_صفر» (n : ℕ) : n + 0 = n := بـ بسط
theorem add_zero' (n : ℕ) : n + 0 = n := by simp
تعريف «ضعف» (x : ℕ) : ℕ := 2 * x
def double (x : ℕ) : ℕ := 2 * x  -- ضعف العدد
مثال : ∀ n : ℕ, n ≤ n + 1 := fun n => Nat.le_succ n
example : (fun x => x + 1) 2 = 3 := rfl
لكل a b : ℕ, a + b = b + a → b + a = a + b
افترض h : a → b ⊢ ¬b → ¬a
مثال (f : ℕ → ℕ) (h : ∀ x, f x = x) : f ٣ = ٣ := بـ بسط [h]
#eval IO.println "مرحبا بالعالم"
-- English comment at the end of the file
def «مجموع» (a b : ℕ) : ℕ := a + b  /- تعليق كتلي -/
⟨h₁, h₂⟩ ∧ (x ∈ S ↔ x ∉ T) ∨ ∃ y, y ≠ x

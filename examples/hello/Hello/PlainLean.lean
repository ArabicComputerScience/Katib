/-!
# Plain Lean

An ordinary Lean 4 file with no Arabic in it. Katib, the AlBurhan editor,
opens it left to right, like any Lean editor, and the Lean server gives
goals, errors and hover here just as it does for the Arabic files.
Only core Lean is used (no Mathlib).
-/

namespace PlainLean

def double (n : Nat) : Nat := 2 * n

#eval double 21

example (n : Nat) : double n = n + n := by
  unfold double
  omega

theorem zero_add' (n : Nat) : 0 + n = n := by
  induction n with
  | zero => rfl
  | succ k ih => omega

theorem and_swap (p q : Prop) (hp : p) (hq : q) : q ∧ p := by
  constructor
  · exact hq
  · exact hp

structure Point where
  x : Nat
  y : Nat
  deriving Repr

def Point.add (a b : Point) : Point := ⟨a.x + b.x, a.y + b.y⟩

#eval Point.add ⟨1, 2⟩ ⟨3, 4⟩

-- Try it: put the cursor inside this proof to see the goal,
-- then replace `sorry` with `omega`.
theorem exercise (a b : Nat) : a + b = b + a := by
  sorry

end PlainLean

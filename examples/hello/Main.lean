import Hello.Basic

/-! # برنامج أول

يطبع هذا البرنامج تحية بالعربية ثم نتيجة حساب بسيط. -/

def main : IO Unit := do
  IO.println "مرحبا بالعالم!"
  IO.println s!"٢ + ٣ = {«مجموع» 2 3}"

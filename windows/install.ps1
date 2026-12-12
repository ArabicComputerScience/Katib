# Make Katib part of Windows (for your user only, no administrator needed):
#   * double-clicking a .brhn file opens it in Katib (with its project);
#   * right-click a folder, or inside a folder: "Open in Katib" (on Windows 11,
#     under "Show more options");
#   * .lean files get Katib in "Open with";
#   * a "Katib" shortcut on the desktop and in the Start menu.
#
#   powershell -ExecutionPolicy Bypass -File windows\install.ps1
#   powershell -ExecutionPolicy Bypass -File windows\install.ps1 -Uninstall
#
# Each of these runs windows\katib.ps1 (Docker), so keep this folder where it is.

param([switch] $Uninstall)
$ErrorActionPreference = "Stop"
$katib = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $PSScriptRoot "katib.ps1"
$icon = Join-Path $katib "src-tauri\icons\icon.ico"
$classes = "HKCU:\Software\Classes"
$label = "Open in Katib"
$run = "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$launcher`""

$keys = @(
  "$classes\Katib.brhn",
  "$classes\Directory\shell\Katib",
  "$classes\Directory\Background\shell\Katib"
)
$shortcuts = @(
  (Join-Path ([Environment]::GetFolderPath("Desktop")) "Katib.lnk"),
  (Join-Path ([Environment]::GetFolderPath("Programs")) "Katib.lnk")
)

function Set-Default([string] $key, [string] $value) {
  if (-not (Test-Path -LiteralPath $key)) { New-Item -Path $key -Force | Out-Null }
  Set-Item -LiteralPath $key -Value $value
}

if ($Uninstall) {
  foreach ($k in $keys) { if (Test-Path -LiteralPath $k) { Remove-Item -LiteralPath $k -Recurse -Force } }
  $ext = "$classes\.brhn"
  if ((Test-Path -LiteralPath $ext) -and ((Get-Item -LiteralPath $ext).GetValue("") -eq "Katib.brhn")) { Remove-Item -LiteralPath $ext -Recurse -Force }
  foreach ($e in ".brhn", ".lean") {
    $owp = "$classes\$e\OpenWithProgids"
    if (Test-Path -LiteralPath $owp) { Remove-ItemProperty -LiteralPath $owp -Name "Katib.brhn" -ErrorAction SilentlyContinue }
  }
  foreach ($s in $shortcuts) { if (Test-Path -LiteralPath $s) { Remove-Item -LiteralPath $s -Force } }
  Write-Host "Katib was removed from Explorer."
} else {
  # .brhn files: an AlBurhan file, opened by Katib.
  Set-Default "$classes\Katib.brhn" "AlBurhan file"
  Set-Default "$classes\Katib.brhn\DefaultIcon" "`"$icon`""
  Set-Default "$classes\Katib.brhn\shell\open\command" "$run `"%1`""
  Set-Default "$classes\.brhn" "Katib.brhn"
  New-Item -Path "$classes\.brhn\OpenWithProgids" -Force | Out-Null
  New-ItemProperty -LiteralPath "$classes\.brhn\OpenWithProgids" -Name "Katib.brhn" -Value "" -PropertyType String -Force | Out-Null
  # .lean files: Katib in "Open with" (the usual program stays the default).
  New-Item -Path "$classes\.lean\OpenWithProgids" -Force | Out-Null
  New-ItemProperty -LiteralPath "$classes\.lean\OpenWithProgids" -Name "Katib.brhn" -Value "" -PropertyType String -Force | Out-Null

  # Folders: right-click on a folder, or on the empty space inside one.
  foreach ($k in @("$classes\Directory\shell\Katib", "$classes\Directory\Background\shell\Katib")) {
    Set-Default $k $label
    New-ItemProperty -LiteralPath $k -Name "Icon" -Value "`"$icon`"" -PropertyType String -Force | Out-Null
  }
  Set-Default "$classes\Directory\shell\Katib\command" "$run `"%1`""
  Set-Default "$classes\Directory\Background\shell\Katib\command" "$run `"%V`""

  # Shortcuts.
  $shell = New-Object -ComObject WScript.Shell
  foreach ($s in $shortcuts) {
    $lnk = $shell.CreateShortcut($s)
    $lnk.TargetPath = "powershell.exe"
    $lnk.Arguments = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Minimized -File `"$launcher`""
    $lnk.WorkingDirectory = $katib
    $lnk.IconLocation = $icon
    $lnk.Description = "Katib, the editor for AlBurhan and Lean"
    $lnk.Save()
  }
  Write-Host "Done. Double-click a .brhn file, or right-click a folder > $label."
  Write-Host "(Windows 11: the folder item is under 'Show more options'.)"
}

# Tell Explorer that file types changed.
try {
  Add-Type -Namespace Katib -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, int f, System.IntPtr a, System.IntPtr b);'
  [Katib.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
} catch { }

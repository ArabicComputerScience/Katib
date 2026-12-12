@echo off
rem Katib on Windows, through Docker. See katib.ps1 next to this file.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0katib.ps1" %*

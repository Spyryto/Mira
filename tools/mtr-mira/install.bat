@echo off
setlocal DisableDelayedExpansion
set "NoDefaultCurrentDirectoryInExePath=1"
node "%~dp0mtr.mjs" setup
set "rc=%errorlevel%"
if not defined CI pause
exit /b %rc%

@echo off
setlocal DisableDelayedExpansion
set "NoDefaultCurrentDirectoryInExePath=1"
node "%~dp0mtr.mjs" %*
exit /b %errorlevel%

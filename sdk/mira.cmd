@echo off
setlocal
set "NoDefaultCurrentDirectoryInExePath=1"
rem Resolve the bootstrap relative to this launcher; preserve the caller's cwd.
if not defined MIRA_RUNTIME set "MIRA_RUNTIME=auto"
if /i "%MIRA_RUNTIME%"=="node" goto node
if /i "%MIRA_RUNTIME%"=="php" goto php
if /i not "%MIRA_RUNTIME%"=="auto" goto invalid
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if not errorlevel 1 goto run_node
php -r "exit(PHP_VERSION_ID >= 80300 && function_exists('proc_open') && extension_loaded('mbstring') ? 0 : 1);" >nul 2>&1
if not errorlevel 1 goto run_php
echo Mira needs Node 22+ or PHP CLI 8.3+ with proc_open and mbstring. 1>&2
exit /b 1
:node
node -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" >nul 2>&1
if not errorlevel 1 goto run_node
echo MIRA_RUNTIME=node requires Node 22+. 1>&2
exit /b 1
:php
php -r "exit(PHP_VERSION_ID >= 80300 && function_exists('proc_open') && extension_loaded('mbstring') ? 0 : 1);" >nul 2>&1
if not errorlevel 1 goto run_php
echo MIRA_RUNTIME=php requires PHP CLI 8.3+ with proc_open and mbstring. 1>&2
exit /b 1
:invalid
echo MIRA_RUNTIME must be auto, node or php. 1>&2
exit /b 1
:run_node
node "%~dp0mira.js" %*
exit /b %errorlevel%
:run_php
php "%~dp0mira.php" %*
exit /b %errorlevel%

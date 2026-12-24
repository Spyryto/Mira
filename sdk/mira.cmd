@echo off
setlocal DisableDelayedExpansion
set "NoDefaultCurrentDirectoryInExePath=1"
rem FOR /F runs each fixed probe in a child cmd. A PATH batch alias can
rem transfer control there without taking over this launcher. Never CALL user arguments.
set "MIRA_NODE_EXE="
set "MIRA_PHP_EXE="
for /f "delims=" %%I in ('node -p "Number(process.versions.node.split('.')[0]) >= 22 ? process.execPath : ''" 2^>nul') do if exist "%%I" set "MIRA_NODE_EXE=%%I"
for /f "delims=" %%I in ('php -r "if (PHP_VERSION_ID >= 80300 && function_exists('proc_open') && extension_loaded('mbstring')) echo PHP_BINARY;" 2^>nul') do if exist "%%I" set "MIRA_PHP_EXE=%%I"

if not defined MIRA_RUNTIME set "MIRA_RUNTIME=auto"
if /i "%MIRA_RUNTIME%"=="node" goto node
if /i "%MIRA_RUNTIME%"=="php" goto php
if /i not "%MIRA_RUNTIME%"=="auto" goto invalid
if defined MIRA_NODE_EXE goto node
if defined MIRA_PHP_EXE goto php
echo Mira needs Node 22+ or PHP CLI 8.3+ with proc_open and mbstring on PATH. 1>&2
exit /b 1
:invalid
echo MIRA_RUNTIME must be auto, node or php. 1>&2
exit /b 1
:node
if not defined MIRA_NODE_EXE goto missing_node
if not defined MIRA_PHP_EXE set "MIRA_PHP_EXE=missing"
"%MIRA_NODE_EXE%" "%~dp0mira.js" %*
exit /b %errorlevel%
:php
if not defined MIRA_PHP_EXE goto missing_php
if not defined MIRA_NODE_EXE set "MIRA_NODE_EXE=missing"
"%MIRA_PHP_EXE%" "%~dp0mira.php" %*
exit /b %errorlevel%
:missing_node
echo MIRA_RUNTIME=node requires Node 22+ on PATH. 1>&2
exit /b 1
:missing_php
echo MIRA_RUNTIME=php requires PHP CLI 8.3+ with proc_open and mbstring on PATH. 1>&2
exit /b 1

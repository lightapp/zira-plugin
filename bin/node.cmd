@echo off
rem Lets skills run "node ..." on a computer without Node.js; see bin/node.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0..\runtime\zira-node.ps1" %*
exit /b %ERRORLEVEL%

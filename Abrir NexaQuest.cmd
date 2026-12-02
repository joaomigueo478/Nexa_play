@echo off
setlocal
pushd "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
    echo Instale o Node.js 22 ou superior para abrir o NexaQuest.
    pause
    popd
    exit /b 1
)
node.exe "scripts\abrir-local.mjs" %*
set "NEXA_EXIT=%ERRORLEVEL%"
if not "%NEXA_EXIT%"=="0" pause
popd
exit /b %NEXA_EXIT%

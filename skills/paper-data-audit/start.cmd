@echo off
setlocal
pushd "%~dp0"
python -X utf8 -B scripts\start.py %*
set result=%errorlevel%
if "%~1"=="" pause
popd
exit /b %result%

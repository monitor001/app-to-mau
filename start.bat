@echo off
cd /d "%~dp0"
echo Dang mo APP To mau...
start "" http://127.0.0.1:5190/
where python >nul 2>nul
if %errorlevel%==0 (
  python -m http.server 5190 --bind 127.0.0.1
) else (
  node serve.mjs
)

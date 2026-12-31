@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Get it from https://nodejs.org and run this file again.
  echo Node.js kurulu degil. https://nodejs.org adresinden kur ve bu dosyayi yeniden calistir.
  pause
  exit /b 1
)
node bot.js %*
pause

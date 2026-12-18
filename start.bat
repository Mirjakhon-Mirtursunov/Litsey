@echo off
chcp 65001 >nul
title ARENA - Битва Пятерых (сервер)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo   Не найден Node.js. Установите его с https://nodejs.org ^(версия LTS^), затем запустите start.bat снова.
  echo.
  pause
  exit /b 1
)
node server.js --open
pause

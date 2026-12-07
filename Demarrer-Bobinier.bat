@echo off
chcp 65001 >nul
title Bobinier
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n est pas installe. Installez la version LTS depuis https://nodejs.org puis relancez ce fichier.
  start "" https://nodejs.org/fr
  pause
  exit /b
)
if not exist node_modules (
  echo Premiere installation, une minute...
  call npm install --omit=dev --no-audit --no-fund
)
if not exist .env copy .env.example .env >nul
start "" http://localhost:7920
node --no-warnings --env-file-if-exists=.env src/server.js
pause

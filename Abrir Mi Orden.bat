@echo off
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo No encontre Node.js en esta computadora.
  echo Puedes abrir index.html en tu navegador, o instalar Node.js para usar la version instalable.
  pause
  exit /b 1
)
node server.js --open

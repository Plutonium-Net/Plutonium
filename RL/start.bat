@echo off
cd /d "%~dp0server"
start "" "http://127.0.0.1:8787/"
node server.mjs
pause

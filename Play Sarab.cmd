@echo off
title Sarab
cd /d "%~dp0"
where node >nul 2>nul || (echo Sarab needs Node.js: https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install
node scripts\play.mjs || pause

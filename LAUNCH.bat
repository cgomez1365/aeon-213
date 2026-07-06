@echo off
title Project AEON — Command Center
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo.
  echo  [ERROR] Node.js is not installed.
  echo  Download it at: https://nodejs.org
  echo.
  pause
  exit /b 1
)
node launch.js
pause

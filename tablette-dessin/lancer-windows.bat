@echo off
chcp 65001 >nul
title Tablette de dessin
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 serveur.py %*
) else (
  python serveur.py %*
)
if errorlevel 1 (
  echo.
  echo Python est introuvable, ou le serveur s'est arrete sur une erreur.
  echo Installe Python depuis https://www.python.org/downloads/
  echo en cochant "Add python.exe to PATH" pendant l'installation.
)
pause

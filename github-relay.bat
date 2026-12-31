@echo off
chcp 65001 >nul
title GitHub Local Relay
echo ================================================
echo  GitHub local relay - http://127.0.0.1:17890
echo  Keep this window open while using GitHub.
echo ================================================
python "%~dp0github-relay.py"
pause

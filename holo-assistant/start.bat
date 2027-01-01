@echo off
chcp 65001 >nul
title HOLO 全息助理本地服务 (127.0.0.1:8765)
cd /d "%~dp0"
echo 请保持本窗口开启，在系统 Edge 打开：http://127.0.0.1:8765/index.html
"D:\Python312\python.exe" -m http.server 8765 --bind 127.0.0.1

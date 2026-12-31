@echo off
chcp 65001 >nul
title GitHub SSH 一键连接
set "KEY=%USERPROFILE%\.ssh\id_ed25519.pub"

if not exist "%KEY%" (
  echo [1/4] 生成 SSH 密钥...
  ssh-keygen -t ed25519 -C "16876@qq.com" -f "%USERPROFILE%\.ssh\id_ed25519" -N ""
)

echo [2/4] 检查本地中转...
python -c "import socket,sys; s=socket.socket(); sys.exit(0 if s.connect_ex(('127.0.0.1',17890))==0 else 1)" 2>nul
if errorlevel 1 start /min "" "%~dp0github-relay.bat"

echo [3/4] 公钥已复制到剪贴板，正在打开 GitHub 添加页面...
clip < "%KEY%"
start "" "https://github.com/settings/ssh/new"

echo.
echo     在页面 Title 随便填，Key 框按 Ctrl+V，点 Add SSH key。
echo     完成后回到本窗口按任意键自动验证并推送。
echo.
pause >nul

echo [4/4] 验证 GitHub SSH 连接...
ssh -o StrictHostKeyChecking=accept-new -T git@github.com
echo.
pause

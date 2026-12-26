@echo off
chcp 65001 >nul 2>&1
title Google Drive File Viewer
echo.
echo  ╔══════════════════════════════════════════╗
echo  ║   Google Drive File Viewer - Local Server ║
echo  ╚══════════════════════════════════════════╝
echo.

:: ตรวจหา Python
where python >nul 2>&1
if %errorlevel%==0 (
    echo  [OK] ใช้ Python เปิดเซิร์ฟเวอร์...
    echo.
    echo  เปิดเบราว์เซอร์ไปที่ http://localhost:8000/index.html
    echo  กด Ctrl+C เพื่อหยุดเซิร์ฟเวอร์
    echo.
    start http://localhost:8000/index.html
    python -m http.server 8000
    pause
    exit /b
)

:: ลอง py (Python Launcher)
where py >nul 2>&1
if %errorlevel%==0 (
    echo  [OK] ใช้ Python เปิดเซิร์ฟเวอร์...
    echo.
    echo  เปิดเบราว์เซอร์ไปที่ http://localhost:8000/index.html
    echo  กด Ctrl+C เพื่อหยุดเซิร์ฟเวอร์
    echo.
    start http://localhost:8000/index.html
    py -m http.server 8000
    pause
    exit /b
)

:: ลอง Node.js
where node >nul 2>&1
if %errorlevel%==0 (
    echo  [OK] ใช้ Node.js เปิดเซิร์ฟเวอร์...
    echo.
    echo  เปิดเบราว์เซอร์ไปที่ http://localhost:8000/index.html
    echo  กด Ctrl+C เพื่อหยุดเซิร์ฟเวอร์
    echo.
    start http://localhost:8000/index.html
    node "%~dp0tools\dev_server.js" 8000
    pause
    exit /b
)

:: ไม่มีอะไรเลย
echo  [ERROR] ไม่พบ Python หรือ Node.js บนเครื่องนี้
echo.
echo  กรุณาติดตั้ง Python ก่อน:
echo  >>> https://www.python.org/downloads/
echo.
echo  หรือ Node.js:
echo  >>> https://nodejs.org/
echo.
pause

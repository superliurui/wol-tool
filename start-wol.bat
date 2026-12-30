@echo off
chcp 65001 >nul
cd /d "C:\Users\mini\WorkBuddy\2026-12-30-20-07-39"
set PATH=C:\Users\mini\.workbuddy\binaries\node\versions\22.23.4-6;%PATH%
node wol-server.js
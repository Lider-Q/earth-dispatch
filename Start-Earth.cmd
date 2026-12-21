@echo off
setlocal
cd /d "%~dp0"
where py >nul 2>nul && (py -3 -m tooling.serve --port 0 --open & exit /b)
where python >nul 2>nul && (python -m tooling.serve --port 0 --open & exit /b)
echo Python 3.10+ is required. Install it or run a static web server for the site folder.
pause

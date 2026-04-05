@echo off
chcp 65001 > nul
title Shared Editor

echo ====================================
echo   Shared Editor - 서버 시작
echo ====================================
echo.

REM 이미 서버가 실행 중인지 확인
curl -s -o nul -w "%%{http_code}" http://localhost:8080 2>nul | findstr /C:"200" > nul
if %errorlevel% == 0 (
    echo [OK] 서버가 이미 실행 중입니다.
    echo 브라우저를 열겠습니다...
    timeout /t 1 /nobreak > nul
    start http://localhost:8080
    goto :end
)

echo 서버를 시작합니다. 잠시 기다려주세요...
echo (처음 실행 시 30초 정도 걸릴 수 있습니다)
echo.

REM 새 창에서 서버 실행
start "Shared Editor Server" cmd /k "title Shared Editor Server && .\gradlew.bat bootRun"

REM 서버 시작될 때까지 대기 (최대 60초)
set COUNT=0
:wait_loop
timeout /t 2 /nobreak > nul
set /a COUNT+=2
echo 대기 중... %COUNT%초
curl -s -o nul -w "%%{http_code}" http://localhost:8080 2>nul | findstr /C:"200" > nul
if %errorlevel% == 0 goto :server_ready
if %COUNT% GEQ 60 goto :timeout

goto :wait_loop

:server_ready
echo.
echo ====================================
echo   서버 시작 완료!
echo   http://localhost:8080
echo ====================================
echo.
timeout /t 1 /nobreak > nul
start http://localhost:8080
goto :end

:timeout
echo.
echo [경고] 서버 시작 시간이 초과되었습니다.
echo 서버 창에서 오류를 확인하세요.
echo 수동으로 http://localhost:8080 에 접속해보세요.
pause
goto :end

:end
echo.
echo 브라우저가 열렸습니다. 이 창은 닫아도 됩니다.
echo (서버는 "Shared Editor Server" 창에서 실행 중)
echo.
pause

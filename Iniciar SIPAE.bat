@echo off
setlocal
cd /d "%~dp0"
if not defined PORT set "PORT=8000"
set "SIPAE_HOST=127.0.0.1"
set "SIPAE_URL=http://127.0.0.1:%PORT%"

rem Requer Node.js 24 ou superior (SQLite embutido node:sqlite). Mesma versao do Dockerfile e do .nvmrc.
where node >nul 2>nul
if errorlevel 1 goto node_missing
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)"
if errorlevel 1 goto node_old

rem Instala as dependencias na primeira execucao.
if not exist "%~dp0node_modules\express\package.json" (
  echo Instalando dependencias do SIPAE...
  call npm install --omit=dev
  if errorlevel 1 goto setup_error
)

rem Se o SIPAE ja estiver rodando, apenas abre o navegador.
call :check_server
if not errorlevel 1 goto open_browser

start "SIPAE - servidor" cmd.exe /k node server.js
call :wait_for_server
if errorlevel 1 goto server_error

:open_browser
start "" "%SIPAE_URL%"
goto end

:check_server
node -e "fetch(process.env.SIPAE_URL+'/login',{signal:AbortSignal.timeout(1000)}).then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" >nul 2>nul
exit /b %errorlevel%

:wait_for_server
for /l %%n in (1,1,15) do (
  call :check_server
  if not errorlevel 1 exit /b 0
  timeout /t 1 /nobreak >nul
)
exit /b 1

:node_missing
echo.
echo O Node.js nao foi encontrado. Instale o Node.js 24 ou superior em https://nodejs.org e tente novamente.
pause
goto end

:node_old
echo.
echo A versao do Node.js instalada e antiga. O SIPAE requer o Node.js 24 ou superior (https://nodejs.org).
node --version
pause
goto end

:setup_error
echo.
echo Nao foi possivel instalar as dependencias do SIPAE. Confira a conexao com a internet e tente novamente.
pause
goto end

:server_error
echo.
echo O servidor nao respondeu em %SIPAE_URL%. Veja a mensagem na janela SIPAE - servidor.
pause

:end
endlocal

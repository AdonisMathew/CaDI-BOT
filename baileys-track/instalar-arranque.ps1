# Registra (o actualiza) la tarea "CaDI" del Programador de tareas de Windows:
# cada vez que iniciás sesión, arranca a CaDI (bridge + n8n) con PM2, sin
# abrir ventanas. Si ya estaba corriendo, no toca nada (ver arrancar.cjs).
#
# Usarlo una sola vez, desde esta carpeta, en PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\instalar-arranque.ps1
# Para sacar la tarea:
#   Unregister-ScheduledTask -TaskName CaDI -Confirm:$false

$ErrorActionPreference = 'Stop'

$node = (Get-Command node).Source
$script = Join-Path $PSScriptRoot 'arrancar.cjs'
$usuario = "$env:USERDOMAIN\$env:USERNAME"

# conhost --headless corre node sin mostrar la ventana negra al iniciar sesión.
$accion = New-ScheduledTaskAction `
  -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless `"$node`" `"$script`"" `
  -WorkingDirectory $PSScriptRoot

$disparador = New-ScheduledTaskTrigger -AtLogOn -User $usuario
$disparador.Delay = 'PT20S' # le da unos segundos a la red después de iniciar sesión

# Una notebook: que arranque también a batería. arrancar.cjs termina en menos
# de un par de minutos (PM2 sigue solo), así que 10 minutos de límite sobran.
$opciones = New-ScheduledTaskSettingsSet `
  -AllowStartIfOnBatteries `
  -DontStopIfGoingOnBatteries `
  -StartWhenAvailable `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 10) `
  -MultipleInstances IgnoreNew

$principal = New-ScheduledTaskPrincipal -UserId $usuario -LogonType Interactive -RunLevel Limited

Register-ScheduledTask `
  -TaskName 'CaDI' `
  -Description 'Arranca a CaDI (bridge de WhatsApp + n8n) con PM2 al iniciar sesión. Ver baileys-track/arrancar.cjs.' `
  -Action $accion `
  -Trigger $disparador `
  -Settings $opciones `
  -Principal $principal `
  -Force | Out-Null

Write-Host "Listo: la tarea 'CaDI' arranca a CaDI cada vez que iniciás sesión."
Write-Host "Para arrancarla ahora sin cerrar sesión: Start-ScheduledTask -TaskName CaDI"
Write-Host "Qué hizo cada vez: data\arranque.log"

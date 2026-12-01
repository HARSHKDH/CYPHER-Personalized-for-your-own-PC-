# Resolve the project root from this script's location (scripts/..) so the
# installer works from any clone, not just one machine.
$projectRoot = Split-Path -Parent $PSScriptRoot
$startupFolder = [System.Environment]::GetFolderPath('Startup')
$vbsPath = Join-Path $projectRoot 'cypher-autostart.vbs'
$shortcutPath = Join-Path $startupFolder 'CYPHER-Autostart.lnk'

# Remove the shortcut from before the rename, otherwise it would point at a
# launcher script that no longer exists (and the app would start twice).
$legacyShortcut = Join-Path $startupFolder 'JARVIS-Autostart.lnk'
if (Test-Path $legacyShortcut) {
    Remove-Item $legacyShortcut -Force
    Write-Host "   Removed old shortcut: $legacyShortcut"
}

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = 'wscript.exe'
$shortcut.Arguments = '"' + $vbsPath + '"'
$shortcut.WorkingDirectory = $projectRoot
$shortcut.Description = 'CYPHER AI Assistant Auto-Start'
$shortcut.Save()

Write-Host "✅ CYPHER Autostart installed successfully!"
Write-Host "   Shortcut: $shortcutPath"
Write-Host "   Targets : $vbsPath"
Write-Host ""
Write-Host "CYPHER will now launch automatically every time you log into Windows."

$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '../..')
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$install=Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation'
$installer=(Resolve-Path "dist/windows/Canvas-Pro-$version-windows-x64.exe").Path
$setup=Start-Process $installer -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART `"/DIR=$install`"" -Wait -PassThru
if ($setup.ExitCode) { throw "Install failed: $($setup.ExitCode)" }
node scripts/windows/smoke.cjs $install
if ($LASTEXITCODE) { throw 'Installed Windows app smoke test failed.' }

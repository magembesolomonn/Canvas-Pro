$ErrorActionPreference='Stop'
Set-Location (Join-Path $PSScriptRoot '../..')
$version=(Get-Content package.json -Raw | ConvertFrom-Json).version
$install=Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation'
$installer=(Resolve-Path "dist/windows/Canvas-Pro-$version-windows-x64.exe").Path
$setup=Start-Process $installer -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART `"/DIR=$install`"" -Wait -PassThru
if ($setup.ExitCode) { throw "Install failed: $($setup.ExitCode)" }
$appRoot=Join-Path $install 'resources/app'
foreach ($folder in 'src','electron','chrome-extension') {
  foreach ($file in Get-ChildItem $folder -File -Recurse) {
    $relative=[IO.Path]::GetRelativePath((Get-Location).Path,$file.FullName)
    $installed=Join-Path $appRoot $relative
    if ((Get-FileHash -LiteralPath $file.FullName).Hash -ne (Get-FileHash -LiteralPath $installed).Hash) {
      throw "Installed file differs from release source: $relative"
    }
  }
}
node scripts/windows/smoke.cjs $install
if ($LASTEXITCODE) { throw 'Installed Windows app smoke test failed.' }

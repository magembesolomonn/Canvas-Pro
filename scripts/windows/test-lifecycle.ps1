$ErrorActionPreference = 'Stop'
if ($env:RUNNER_OS -ne 'Windows' -or $env:GITHUB_ACTIONS -ne 'true') {
  throw 'Use the disposable Windows Actions runner for this test.'
}
$install = Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation'
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$installer = (Resolve-Path "dist/windows/Canvas-Pro-$version-windows-x64.exe").Path
$keys = foreach ($browser in 'Google\Chrome','Chromium','imput\Helium','Microsoft\Edge') {
  "HKCU:\Software\$browser\NativeMessagingHosts\com.canvaspro.capture"
}
function Assert-Installation {
  foreach ($file in 'Canvas Pro.exe','CanvasHost.exe','native-host.json','unins000.exe') {
    if (!(Test-Path -LiteralPath (Join-Path $install $file))) { throw "Missing $file" }
  }
  foreach ($key in $keys) {
    if ((Get-Item -LiteralPath $key).GetValue('') -ne (Join-Path $install 'native-host.json')) {
      throw "Incorrect native messaging registration at $key"
    }
  }
}
Assert-Installation
$flags = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART'
$repair = Start-Process $installer -ArgumentList "$flags `"/DIR=$install`"" -Wait -PassThru
if ($repair.ExitCode) { throw "Reinstall failed with $($repair.ExitCode)" }
Assert-Installation
$remove = Start-Process (Join-Path $install 'unins000.exe') -ArgumentList $flags -Wait -PassThru
if ($remove.ExitCode) { throw "Uninstall failed with $($remove.ExitCode)" }
foreach ($key in $keys) {
  if (Test-Path -LiteralPath $key) { throw "Stale native messaging registration at $key" }
}
foreach ($file in 'Canvas Pro.exe','CanvasHost.exe','native-host.json') {
  if (Test-Path -LiteralPath (Join-Path $install $file)) { throw "Uninstall left $file behind" }
}
Get-FileHash $installer -Algorithm SHA256 | Format-List
Get-AuthenticodeSignature $installer | Format-List Status,StatusMessage

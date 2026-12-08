$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$image = Join-Path $env:RUNNER_TEMP 'canvas-ocr-verification.png'
$bitmap = New-Object Drawing.Bitmap(860, 160)
$graphics = [Drawing.Graphics]::FromImage($bitmap)
$font = New-Object Drawing.Font('Arial', 48)
try {
  $graphics.Clear([Drawing.Color]::White)
  $graphics.DrawString('Canvas Library', $font, [Drawing.Brushes]::Black, 30, 24)
  $bitmap.Save($image, [Drawing.Imaging.ImageFormat]::Png)
} finally { $font.Dispose(); $graphics.Dispose(); $bitmap.Dispose() }
$helper = Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation/resources/app/electron/windows-ocr.ps1'
$output = & "$env:WINDIR/System32/WindowsPowerShell/v1.0/powershell.exe" -NoProfile -NonInteractive -ExecutionPolicy RemoteSigned -File $helper $image
if ($LASTEXITCODE -ne 0) { throw 'Installed Windows OCR helper failed.' }
if (($output | ConvertFrom-Json).text -notmatch 'Canvas\s+Library') { throw 'OCR did not recognize the fixture text.' }

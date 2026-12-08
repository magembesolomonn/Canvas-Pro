$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Drawing
$helper=Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation/CanvasHost.exe'
foreach ($item in @(@('cover.jpg',900),@('icon.png',64))) {
  $output=Join-Path $env:RUNNER_TEMP $item[0]
  & $helper --bookmark-image (Resolve-Path tests/fixtures/Portrait.png).Path $output $item[1] any
  if ($LASTEXITCODE) { throw "Could not generate $($item[0])" }
  $bitmap=[Drawing.Image]::FromFile($output)
  try {
    if ($bitmap.Height -le 1 -or $bitmap.Height -gt $item[1] -or $bitmap.Width -ge $bitmap.Height) { throw 'Invalid bookmark thumbnail dimensions' }
    $expected=if ($item[0] -like '*.png') { [Drawing.Imaging.ImageFormat]::Png } else { [Drawing.Imaging.ImageFormat]::Jpeg }
    if ($bitmap.RawFormat.Guid -ne $expected.Guid) { throw 'Incorrect cached image format' }
  } finally { $bitmap.Dispose() }
}

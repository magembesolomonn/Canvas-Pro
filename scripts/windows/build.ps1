param([switch]$BundleDocumentConverter = $true)

$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '../..')
$root = (Get-Location).Path
$version = (Get-Content package.json -Raw | ConvertFrom-Json).version
$electron = (Get-Content package-lock.json -Raw | ConvertFrom-Json -AsHashtable).packages.'node_modules/electron'.version
if ($electron -ne '45.2.1') { throw 'Update the Windows Electron checksum for this version.' }
$build = Join-Path $root 'dist/windows'
$runtime = Join-Path $build 'runtime'
if (Test-Path $runtime) { throw "Move the existing $runtime aside before rebuilding." }
New-Item -ItemType Directory -Force $build | Out-Null
$zip = Join-Path $build "electron-v$electron-win32-x64.zip"
if (!(Test-Path $zip)) {
  curl.exe --fail --location --retry 3 --output $zip "https://github.com/electron/electron/releases/download/v$electron/electron-v$electron-win32-x64.zip"
  if ($LASTEXITCODE) { throw 'Electron download failed.' }
}
if ((Get-FileHash $zip).Hash -ne '7c342aee45d5b4ccafe5dfe9037028796b082735a576e21e2b4e2d8422ebb727') { throw 'Unexpected Electron runtime checksum.' }
Expand-Archive $zip $runtime
node scripts/bundle-downloader.cjs (Join-Path $runtime resources)
if ($LASTEXITCODE) { throw 'Downloader bundling failed.' }
node scripts/build-document-artwork.cjs (Join-Path $runtime resources)
if ($LASTEXITCODE) { throw 'Document artwork bundling failed.' }
Copy-Item node_modules/ag-psd/LICENSE "$runtime/resources/ag-psd-LICENSE"
Copy-Item assets/CanvasPro.ico $runtime
Rename-Item "$runtime/electron.exe" 'Canvas Pro.exe'
Remove-Item "$runtime/resources/default_app.asar"
$appDir = New-Item -ItemType Directory "$runtime/resources/app"
foreach ($folder in 'electron','src','chrome-extension') { Copy-Item $folder $appDir -Recurse }
node scripts/bundle-word-preview.cjs $appDir.FullName
if ($LASTEXITCODE) { throw 'Word preview bundling failed.' }
@{ name='canvas-pro'; productName='Canvas Pro'; version=$version; main='electron/main.cjs' } | ConvertTo-Json | Set-Content -Encoding ascii "$appDir/package.json"
$extractorArchive = Join-Path $build 'lessmsi.zip'
curl.exe --fail --location --retry 3 --output $extractorArchive 'https://github.com/activescott/lessmsi/releases/download/v2.12.10/lessmsi-v2.12.10.zip'
if ($LASTEXITCODE -or (Get-FileHash $extractorArchive).Hash -ne 'b4848a10ddd66ef34310d1266b69a4cc96b77aba7c35297c490a34ea52b17016') { throw 'MSI extractor verification failed.' }
Expand-Archive $extractorArchive "$runtime/resources/lessmsi"
if ($BundleDocumentConverter) {
  $package = node -p "JSON.stringify(require('./electron/windows-document.cjs').converterPackage)" | ConvertFrom-Json
  if ($LASTEXITCODE) { throw 'Could not load the document converter package information.' }
  $destination = New-Item -ItemType Directory "$runtime/resources/document-converter"
  $converter = Join-Path $build $package.filename
  if (!(Test-Path $converter)) {
    $partial = "$converter.part"
    curl.exe --fail --location --retry 3 --output $partial $package.url
    if ($LASTEXITCODE) { throw 'Document converter download failed.' }
    if ((Get-FileHash $partial -Algorithm SHA256).Hash -ne $package.sha256) { throw 'Document converter checksum failed.' }
    Move-Item $partial $converter
  }
  if ((Get-FileHash $converter -Algorithm SHA256).Hash -ne $package.sha256) { throw 'Document converter checksum failed.' }
  $image = Join-Path $env:TEMP ('canvas-converter-image-' + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory $image | Out-Null
  try {
    $extractor = Join-Path $runtime 'resources/lessmsi/lessmsi.exe'
    & $extractor x $converter ($image + [IO.Path]::DirectorySeparatorChar)
    if ($LASTEXITCODE) { throw 'Document converter extraction failed.' }
    $entry = @(Get-ChildItem -LiteralPath $image -Recurse -Filter 'soffice.com' -File |
      Where-Object { $_.Directory.Name -eq 'program' })
    if ($entry.Count -ne 1) { throw 'Expected one extracted document converter program.' }
    $bundled = Join-Path $destination.FullName $package.version
    Copy-Item -LiteralPath $entry[0].Directory.Parent.FullName -Destination $bundled -Recurse
    if (!(Test-Path -LiteralPath (Join-Path $bundled 'program/soffice.com') -PathType Leaf)) {
      throw 'The extracted document converter is missing from the installer.'
    }
  } finally {
    Remove-Item -LiteralPath $image -Recurse -Force
  }
  @(
    'LibreOffice is provided by The Document Foundation.'
    'Licenses: https://www.libreoffice.org/licenses/'
    'Corresponding source archives: https://www.libreoffice.org/download-other/'
  ) | Set-Content -Encoding ascii (Join-Path $destination 'LibreOffice.txt')
}
$hostSource = Join-Path $PSScriptRoot 'CanvasHost.cs'
node scripts/windows/bundle-text-model.cjs (Join-Path $runtime resources)
if ($LASTEXITCODE) { throw 'Could not bundle the verified offline text model.' }
$csc = Join-Path $env:WINDIR 'Microsoft.NET/Framework64/v4.0.30319/csc.exe'
$framework = Join-Path ${env:ProgramFiles(x86)} 'Reference Assemblies/Microsoft/Framework/.NETFramework/v4.8'
$winRuntime = Get-ChildItem "$env:WINDIR/Microsoft.NET/assembly/GAC_MSIL/System.Runtime.WindowsRuntime/*/System.Runtime.WindowsRuntime.dll" | Select-Object -First 1
if (!$winRuntime) { throw 'Windows Runtime .NET adapter missing' }
$sdkRefs = Join-Path ${env:ProgramFiles(x86)} 'Windows Kits/10/References'
$contracts = foreach ($name in 'Windows.Foundation.UniversalApiContract','Windows.Foundation.FoundationContract') {
  $contract = Get-ChildItem "$sdkRefs/*/$name/*/$name.winmd" | Sort-Object FullName -Descending | Select-Object -First 1
  if (!$contract) { throw "Windows SDK contract missing: $name" }
  "/reference:$($contract.FullName)"
}
& $csc @contracts "/reference:$framework/System.Xaml.dll" "/reference:$framework/Facades/System.Threading.Tasks.dll" "/reference:$framework/Facades/System.Runtime.InteropServices.WindowsRuntime.dll" "/reference:$framework/Facades/System.Runtime.dll" "/reference:$($winRuntime.FullName)" "/reference:$framework/PresentationCore.dll" "/reference:$framework/WindowsBase.dll" /nologo /target:exe /platform:x64 /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/out:$runtime/CanvasHost.exe" $hostSource (Join-Path $PSScriptRoot CaptureHost.cs) (Join-Path $PSScriptRoot PreviewWindow.cs) (Join-Path $PSScriptRoot AssociatedApps.cs) (Join-Path $PSScriptRoot ShareWindow.cs) (Join-Path $PSScriptRoot BookmarkImage.cs)
if ($LASTEXITCODE) { throw 'Native helper build failed.' }
node scripts/windows/host-manifest.cjs $runtime
if ($LASTEXITCODE) { throw 'Native messaging manifest failed.' }
$iscc = Join-Path ${env:ProgramFiles(x86)} 'Inno Setup 6/ISCC.exe'
if (!(Test-Path $iscc)) { $iscc = (Get-Command ISCC.exe -ErrorAction Stop).Source }
& $iscc "/DAppVersion=$version" "/DRuntime=$runtime" "/DOutput=$build" (Join-Path $PSScriptRoot installer.iss)
if ($LASTEXITCODE) { throw 'Installer build failed.' }

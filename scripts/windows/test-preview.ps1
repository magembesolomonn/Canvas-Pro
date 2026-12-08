$ErrorActionPreference='Stop'
$hostPath=Join-Path $env:RUNNER_TEMP 'Canvas Pro smoke installation/CanvasHost.exe'
$fixture=Join-Path $env:RUNNER_TEMP 'canvas-shell-preview.txt'
'Canvas Pro preview verification' | Set-Content $fixture
$process=Start-Process $hostPath -ArgumentList "--preview `"$fixture`" CanvasPreviewVerification" -PassThru
try {
    $deadline=[DateTime]::UtcNow.AddSeconds(15)
    do {
        $process.Refresh()
        if ($process.HasExited) { throw "Windows preview exited with code $($process.ExitCode)" }
        if ($process.MainWindowTitle -eq 'CanvasPreviewVerification') { break }
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    if ($process.MainWindowTitle -ne 'CanvasPreviewVerification') { throw 'Windows preview window did not appear.' }
    $null=$process.CloseMainWindow()
    if (!$process.WaitForExit(5000) -or $process.ExitCode -ne 0) { throw 'Preview did not close cleanly.' }
} finally { if (!$process.HasExited) { $process.Kill() } }

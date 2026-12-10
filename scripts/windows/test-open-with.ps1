param([Parameter(Mandatory)][string]$AssetId)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$desktop = [Windows.Automation.AutomationElement]::RootElement
$all = [Windows.Automation.Condition]::TrueCondition
$children = [Windows.Automation.TreeScope]::Children
$descendants = [Windows.Automation.TreeScope]::Descendants
$valuePattern = [Windows.Automation.ValuePattern]::Pattern
$textPattern = [Windows.Automation.TextPattern]::Pattern
$marker = 'Canvas Pro Open With content verification'

$deadline = [DateTime]::UtcNow.AddSeconds(15)
do {
    $windows = $desktop.FindAll($children, $all) | Where-Object {
        $_.Current.Name -like "*$AssetId*" -and $_.Current.Name -like '*Notepad*'
    }
    foreach ($window in $windows) {
        foreach ($element in $window.FindAll($descendants, $all)) {
            $pattern = $null
            $text = if ($element.TryGetCurrentPattern($valuePattern, [ref]$pattern)) {
                $pattern.Current.Value
            } elseif ($element.TryGetCurrentPattern($textPattern, [ref]$pattern)) {
                $pattern.DocumentRange.GetText(-1)
            }
            if ($text -like "*$marker*") {
                $window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
                Write-Host 'WINDOWS_NATIVE_OPEN_WITH_NOTEPAD_OK'
                exit 0
            }
        }
    }
    Start-Sleep -Milliseconds 250
} while ([DateTime]::UtcNow -lt $deadline)
throw "Notepad did not show the imported file's contents."

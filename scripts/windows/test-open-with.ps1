param([Parameter(Mandatory)][string]$AssetId)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes

$desktop = [Windows.Automation.AutomationElement]::RootElement
$all = [Windows.Automation.Condition]::TrueCondition
$children = [Windows.Automation.TreeScope]::Children
$descendants = [Windows.Automation.TreeScope]::Descendants

function Wait-ForElement($description, [scriptblock]$find) {
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    do {
        try {
            $element = & $find
            if ($element) { return $element }
        } catch [Windows.Automation.ElementNotAvailableException] {}
        Start-Sleep -Milliseconds 200
    } while ([DateTime]::UtcNow -lt $deadline)
    $titles = $desktop.FindAll($children, $all) | ForEach-Object {
        "$($_.Current.Name) [$($_.Current.ClassName), pid $($_.Current.ProcessId)]"
    }
    Get-Process CanvasHost, OpenWith, rundll32, RuntimeBroker, notepad -ErrorAction SilentlyContinue |
        Format-Table ProcessName, Id, MainWindowHandle | Out-Host
    throw "Timed out waiting for $description. Desktop windows: $($titles -join ', ')"
}

$chooser = Wait-ForElement 'the Open With chooser' {
    $picker = @(Get-Process OpenWith -ErrorAction SilentlyContinue)
    $known = $desktop.FindAll($children, $all) | Where-Object {
        $_.Current.Name -match '^(Open with|How do you want to open|Select an app)' -or
        ($picker.Id -contains $_.Current.ProcessId)
    } | Select-Object -First 1
    if ($known) { return $known }
    $desktop.FindAll($descendants, $all) | Where-Object {
        $_.Current.Name -match '^(How do you want to open (this|the)|Select an app to open)'
    } | ForEach-Object {
        $parent = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($_)
        while ($parent -and $parent.Current.ControlType -ne [Windows.Automation.ControlType]::Window) {
            $parent = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($parent)
        }
        $parent
    } | Select-Object -First 1
}
$notepad = Wait-ForElement 'Notepad in the Open With chooser' {
    $notepadCondition = [Windows.Automation.PropertyCondition]::new(
        [Windows.Automation.AutomationElement]::NameProperty, 'Notepad')
    $chooser.FindFirst($descendants, $notepadCondition)
}
$option = $notepad
while ($null -ne $option) {
    $selection = $option.GetSupportedPatterns() | Where-Object { $_ -eq [Windows.Automation.SelectionItemPattern]::Pattern }
    if ($selection) {
        $option.GetCurrentPattern($selection).Select()
        break
    }
    $option = [Windows.Automation.TreeWalker]::ControlViewWalker.GetParent($option)
}
$confirm = Wait-ForElement 'the Open With confirmation button' {
    $chooser.FindAll($descendants, $all) | Where-Object {
        $_.Current.ControlType -eq [Windows.Automation.ControlType]::Button -and
        $_.Current.IsEnabled -and $_.Current.Name -match '^(OK|Just once|Open)$'
    } | Select-Object -First 1
}
$confirm.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke()

$window = Wait-ForElement 'the imported file in Notepad' {
    $desktop.FindAll($children, $all) | Where-Object {
        $_.Current.Name -like "*$AssetId*" -and $_.Current.Name -like '*Notepad*'
    } | Select-Object -First 1
}
$document = Wait-ForElement 'the original file contents in Notepad' {
    $window.FindAll($descendants, $all) | Where-Object {
        $value = $_.GetSupportedPatterns() | Where-Object { $_ -eq [Windows.Automation.ValuePattern]::Pattern }
        $value -and $_.GetCurrentPattern($value).Current.Value -match 'Canvas Pro Open With content verification'
    } | Select-Object -First 1
}
$window.GetCurrentPattern([Windows.Automation.WindowPattern]::Pattern).Close()
Write-Host 'WINDOWS_NATIVE_OPEN_WITH_NOTEPAD_OK'

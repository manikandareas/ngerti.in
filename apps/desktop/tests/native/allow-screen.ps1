param([Parameter(Mandatory = $true)][string]$Application)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$element = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$name = [System.Windows.Automation.PropertyCondition]::new($element::NameProperty, "Ngertiin " + [char]0xB7 + " Computer Use")
$allow = [System.Windows.Automation.PropertyCondition]::new($element::NameProperty, "Allow once")
$until = [DateTime]::UtcNow.AddSeconds(18)
do {
    $dialog = $element::RootElement.FindFirst($scope::Children, $name)
    if ($dialog) {
        $owner = Get-Process -Id $dialog.Current.ProcessId
        if ($owner.Path -ne $Application) { throw "Unexpected consent dialog owner." }
        $button = $dialog.FindFirst($scope::Descendants, $allow)
        if ($button) {
            $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
            exit 0
        }
    }
    Start-Sleep -Milliseconds 200
} until ([DateTime]::UtcNow -ge $until)
throw "The test display consent prompt did not appear."

param([Parameter(Mandatory = $true)][string]$Application)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
# An owned TaskDialog can be nested beneath the workspace in the UIA tree.
# Only the expected application, exact dialog and one-shot button qualify.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class DisplayPrompt {
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr FindWindow(string cls, string name);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll", ExactSpelling = true)]
    public static extern bool PostMessageW(IntPtr hwnd, uint msg, UIntPtr button, IntPtr unused);
}
'@
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$element = [System.Windows.Automation.AutomationElement]
$scope = [System.Windows.Automation.TreeScope]
$name = "Ngertiin " + [char]0xB7 + " Computer Use"
$allow = [System.Windows.Automation.PropertyCondition]::new($element::NameProperty, "Allow once")
$until = [DateTime]::UtcNow.AddSeconds(18)
$stage = "prompt"
do {
    $handle = [DisplayPrompt]::FindWindow("#32770", $name)
    if ($handle -ne [IntPtr]::Zero -and [DisplayPrompt]::IsWindowVisible($handle)) {
        [uint32]$processId = 0
        [void][DisplayPrompt]::GetWindowThreadProcessId($handle, [ref]$processId)
        $owner = Get-Process -Id $processId
        if ($owner.Path -ne $Application) { throw "Unexpected consent dialog owner." }
        $stage = "one-shot choice"
        $dialog = $element::FromHandle($handle)
        $button = $dialog.FindFirst($scope::Descendants, $allow)
        if ($button -and $button.Current.IsEnabled -and $button.Current.ProcessId -eq $owner.Id) {
            # TaskDialog may expose the named label as a Text node with no
            # InvokePattern. Address the verified dialog directly using its
            # TDM_CLICK_BUTTON message and prompt.rs's one-shot IDOK button.
            if ([DisplayPrompt]::PostMessageW($handle, 1126, [UIntPtr]::new([uint32]1), [IntPtr]::Zero)) {
                exit 0
            }
            throw "The one-shot display choice could not be delivered."
        }
    }
    Start-Sleep -Milliseconds 200
} until ([DateTime]::UtcNow -ge $until)
throw "The test display $stage did not appear."

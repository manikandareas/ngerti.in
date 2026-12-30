param([Parameter(Mandatory = $true)][string]$Application)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
# Generate window messages only on the installed, standard-user test instance.
# No changes to the runner's power state, user session or notification settings.
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class TestWindow {
    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint pid);
    [DllImport("user32.dll", SetLastError = true, ExactSpelling = true)]
    public static extern IntPtr SendMessageTimeoutW(IntPtr hwnd, uint msg, UIntPtr wParam,
        IntPtr lParam, uint flags, uint timeout, out UIntPtr result);
}
'@
$instances = @(Get-Process -Name ngertiin-desktop | Where-Object {
    $_.Path -eq $Application -and $_.MainWindowHandle -ne [IntPtr]::Zero
})
if ($instances.Count -ne 1) { throw "Expected a single installed desktop window." }
$owner = $instances[0]
$window = $owner.MainWindowHandle
function Assert-WindowOwner {
    [uint32]$processId = 0
    [void][TestWindow]::GetWindowThreadProcessId($window, [ref]$processId)
    if ($processId -ne $owner.Id -or $owner.HasExited) { throw "The desktop window changed." }
}
function Set-TestMinimized([bool]$expected) {
    Assert-WindowOwner
    $mode = if ($expected) { 6 } else { 9 } # SW_MINIMIZE / SW_RESTORE
    [void][TestWindow]::ShowWindowAsync($window, $mode)
    $until = [DateTime]::UtcNow.AddSeconds(5)
    while ([TestWindow]::IsIconic($window) -ne $expected) {
        if ([DateTime]::UtcNow -ge $until) { throw "The window did not change state." }
        Start-Sleep -Milliseconds 100
    }
    Start-Sleep -Milliseconds 450
}
function Send-SessionSignal([uint32]$message, [uint32]$signal) {
    Assert-WindowOwner
    $result = [UIntPtr]::Zero
    $session = if ($message -eq 0x2B1) { $owner.SessionId } else { 0 }
    $sent = [TestWindow]::SendMessageTimeoutW($window, $message, [UIntPtr]::new($signal),
        [IntPtr]$session, 2, 4000, [ref]$result)
    if ($sent -eq [IntPtr]::Zero) { throw "The desktop did not process a test signal." }
    Start-Sleep -Milliseconds 250
}
try {
    Set-TestMinimized $true
} finally {
    Set-TestMinimized $false
}
# WM_WTSSESSION_CHANGE and WM_POWERBROADCAST must remain independent.
Send-SessionSignal 0x2B1 7  # lock
Send-SessionSignal 0x218 4  # suspend
Send-SessionSignal 0x218 18 # automatic resume while locked
Send-SessionSignal 0x2B1 8  # unlock
Send-SessionSignal 0x218 4  # suspend
Send-SessionSignal 0x218 7  # resume
Send-SessionSignal 0x2B1 4  # remote disconnect
Send-SessionSignal 0x2B1 3  # remote connect

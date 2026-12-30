$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
Add-Type -AssemblyName System.Windows.Forms
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class StopKey {
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
}
'@
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Disposable foreground window'
$form.TopMost = $true
try {
    $form.Show()
    $form.Activate()
    $deadline = [DateTime]::UtcNow.AddSeconds(4)
    while ([StopKey]::GetForegroundWindow() -ne $form.Handle) {
        if ([DateTime]::UtcNow -ge $deadline) { throw "Test window did not receive focus." }
        [System.Windows.Forms.Application]::DoEvents()
        Start-Sleep -Milliseconds 50
    }
    try {
        foreach ($key in 0x11, 0x10, 0x78) { [StopKey]::keybd_event($key, 0, 0, [UIntPtr]::Zero) }
    } finally {
        foreach ($key in 0x78, 0x10, 0x11) { [StopKey]::keybd_event($key, 0, 2, [UIntPtr]::Zero) }
    }
    [System.Windows.Forms.Application]::DoEvents()
    Start-Sleep -Milliseconds 300
} finally {
    $form.Dispose()
}

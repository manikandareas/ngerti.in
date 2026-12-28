param(
    [Parameter(Mandatory = $true)][string]$Application,
    [Parameter(Mandatory = $true)][string]$ProfileDir,
    [Parameter(Mandatory = $true)][ValidateSet("save", "cancel")][string]$Action
)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
$destination = Join-Path $ProfileDir "fixture-export.zip"
if ((Test-Path -LiteralPath $destination) -or !(Test-Path -LiteralPath $ProfileDir -PathType Container)) {
    throw "Expected an unused path in the test profile."
}
# The system common item dialog owns the edit control. Never use the
# clipboard, global keystrokes or a dialog owned by another application.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TestExportDialog {
    private delegate bool Child(IntPtr hwnd, IntPtr data);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    public static extern IntPtr FindWindow(string cls, string name);
    [DllImport("user32.dll")]
    private static extern bool EnumChildWindows(IntPtr parent, Child fn, IntPtr data);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr hwnd, out uint id);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetClassName(IntPtr hwnd, StringBuilder name, int length);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr wParam,
        StringBuilder value, uint flags, uint timeout, out UIntPtr result);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern IntPtr SendMessageTimeout(IntPtr hwnd, uint msg, UIntPtr wParam,
        IntPtr value, uint flags, uint timeout, out UIntPtr result);
    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr hwnd, uint msg, UIntPtr wParam, IntPtr lParam);
    public static bool Owned(IntPtr hwnd, uint owner) {
        uint id;
        return GetWindowThreadProcessId(hwnd, out id) != 0 && id == owner;
    }
    private static string Read(IntPtr hwnd) {
        var value = new StringBuilder(1024);
        UIntPtr result;
        return SendMessageTimeout(hwnd, 13, (UIntPtr)1024, value, 2, 1000, out result) == IntPtr.Zero
            ? "" : value.ToString();
    }
    public static bool Fill(IntPtr dlg, uint owner, string path) {
        bool filled = false;
        EnumChildWindows(dlg, (hwnd,data) => {
            var cls = new StringBuilder(64);
            GetClassName(hwnd, cls, cls.Capacity);
            if (cls.ToString() != "Edit" || !Owned(hwnd, owner)) return true;
            string value = Read(hwnd);
            if (value != "ngertiin-private-export.zip" && value != "ngertiin-private-export") return true;
            UIntPtr result;
            // Replace the selection as an edit. WM_SETTEXT alone can leave
            // the dialog's original item selected despite the new display text.
            SendMessageTimeout(hwnd, 0xB1, UIntPtr.Zero, new IntPtr(-1), 2, 1000, out result);
            SendMessageTimeout(hwnd, 0xC2, (UIntPtr)1, new StringBuilder(path), 2, 1000, out result);
            System.Threading.Thread.Sleep(350);
            filled = Owned(hwnd, owner) && Read(hwnd) == path;
            return !filled;
        }, IntPtr.Zero);
        return filled;
    }
    public static bool Respond(IntPtr dlg, uint owner, uint button) {
        return Owned(dlg, owner) && PostMessage(dlg, 273, (UIntPtr)button, IntPtr.Zero);
    }
}
'@
$owners = @(Get-Process -Name ngertiin-desktop | Where-Object { $_.Path -eq $Application })
if ($owners.Count -ne 1) { throw "Expected a single installed desktop process." }
$owner = $owners[0]
for ($attempt = 0; $attempt -lt 100 -and !$owner.HasExited; $attempt++) {
    Start-Sleep -Milliseconds 120
    $dialog = [TestExportDialog]::FindWindow("#32770", "Save private export")
    if (![TestExportDialog]::Owned($dialog, $owner.Id)) { continue }
    if ($Action -eq "save" -and ![TestExportDialog]::Fill($dialog, $owner.Id, $destination)) { continue }
    $button = if ($Action -eq "save") { 1 } else { 2 }
    if ([TestExportDialog]::Respond($dialog, $owner.Id, $button)) { exit 0 }
}
if ($dialog -and !$owner.HasExited) { [void][TestExportDialog]::Respond($dialog, $owner.Id, 2) }
throw "Could not operate the installed application's ZIP save dialog."

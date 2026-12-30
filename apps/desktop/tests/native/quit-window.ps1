param([Parameter(Mandatory = $true)][string]$Application)
$ErrorActionPreference = "Stop"
if ($env:RUNNER_ENVIRONMENT -ne "github-hosted" -or $env:NGERTIIN_TEST_DISPLAY -ne "1") {
    throw "A disposable Windows test runner is required."
}
# Ask the installed client to quit through its native menu. Deleting the
# WebDriver session first can kill the process during a profile write.
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class TestQuitMenu {
    private delegate bool Visit(IntPtr win, IntPtr extra);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(Visit callback, IntPtr extra);
    [DllImport("user32.dll")]
    private static extern uint GetWindowThreadProcessId(IntPtr win, out uint id);
    [DllImport("user32.dll")]
    private static extern IntPtr GetMenu(IntPtr win);
    [DllImport("user32.dll")]
    private static extern IntPtr GetSubMenu(IntPtr menu, int index);
    [DllImport("user32.dll")]
    private static extern int GetMenuItemCount(IntPtr menu);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)]
    private static extern int GetMenuString(IntPtr menu, uint item, StringBuilder text, int length, uint flags);
    [DllImport("user32.dll")]
    private static extern uint GetMenuItemID(IntPtr menu, int index);
    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr win, uint msg, UIntPtr item, IntPtr extra);
    public static bool Request(uint owner) {
        bool sent = false;
        EnumWindows((win,unused) => {
            uint id;
            if (GetWindowThreadProcessId(win, out id) == 0 || id != owner) return true;
            var menu = GetMenu(win);
            if (menu == IntPtr.Zero) return true;
            var app = GetSubMenu(menu, 0);
            if (app == IntPtr.Zero) return true;
            for (int i=0; i<GetMenuItemCount(app); ++i) {
                var text = new StringBuilder(128);
                if (GetMenuString(app, (uint)i, text, 128, 0x400) == 0) continue;
                if (text.ToString().Split('\t')[0].Replace("&","") != "Quit Ngertiin") continue;
                uint cmd = GetMenuItemID(app, i);
                if (cmd == UInt32.MaxValue || GetWindowThreadProcessId(win, out id) == 0 || id != owner) continue;
                sent = PostMessage(win, 0x111, (UIntPtr)cmd, IntPtr.Zero);
                return !sent;
            }
            return true;
        }, IntPtr.Zero);
        return sent;
    }
}
'@
$owners = @(Get-Process -Name ngertiin-desktop | Where-Object { $_.Path -eq $Application })
if ($owners.Count -ne 1 -or ![TestQuitMenu]::Request($owners[0].Id)) {
    throw "The installed Quit Ngertiin menu was unavailable."
}
if (!$owners[0].WaitForExit(20000)) { throw "The installed application did not exit." }

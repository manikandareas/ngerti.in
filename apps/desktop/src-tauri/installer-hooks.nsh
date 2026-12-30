; Tauri overlays resources when reinstalling the same version. Each build
; has content-hashed assets. Let the registered per-user uninstaller remove
; just its own files before writing the next revision, preserving app data.
!macro NSIS_HOOK_PREINSTALL
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
    Push $0
    Push $1
    ReadRegStr $0 SHCTX "${UNINSTKEY}" "UninstallString"
    ReadRegStr $1 SHCTX "${UNINSTKEY}" "MainBinaryName"
    ${If} $0 != '$\"$INSTDIR\uninstall.exe$\"'
    ${OrIf} $1 != "${MAINBINARYNAME}.exe"
      MessageBox MB_ICONSTOP "This folder already contains another installation. Choose a different folder." /SD IDOK
      Abort
    ${EndIf}
    ; Request delete access without changing the file. Never have a silent
    ; uninstaller close a running workspace on behalf of an interactive user.
    System::Call 'kernel32::CreateFileW(w "$INSTDIR\${MAINBINARYNAME}.exe", i 0x80010000, i 0, p 0, i 3, i 0x80, p 0) p .r1'
    ${If} $1 = -1
      MessageBox MB_ICONSTOP "Quit Ngertiin from its tray menu and try again." /SD IDOK
      Abort
    ${EndIf}
    System::Call 'kernel32::CloseHandle(p r1)'
    ClearErrors
    ExecWait '"$INSTDIR\uninstall.exe" /S /UPDATE _?=$INSTDIR' $0
    ${If} ${Errors}
    ${OrIf} $0 != 0
    ${OrIf} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
      MessageBox MB_ICONSTOP "Close Ngertiin before replacing the previous installation." /SD IDOK
      Abort
    ${EndIf}
    ; Running an NSIS uninstaller in place leaves that program behind.
    Delete "$INSTDIR\uninstall.exe"
    Pop $1
    Pop $0
  ${EndIf}
!macroend

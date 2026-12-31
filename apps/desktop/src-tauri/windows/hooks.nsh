; Additions to the installer of Tauri (bundle.windows.nsis.installerHooks).

; Agents keep wp-assistant.exe running, and it may be changing a site at this moment. Windows does not let a running program
; be replaced or deleted, but moved: it goes on until its agent ends it, and is deleted by a later installation.
!macro WPA_MAKE_ROOM
  Push $0
  Delete "$TEMP\wp-assistant-old-*.exe"
  ${If} ${FileExists} "$INSTDIR\wp-assistant.exe"
    System::Call 'kernel32::GetTickCount() i .r0'
    Rename "$INSTDIR\wp-assistant.exe" "$TEMP\wp-assistant-old-$0.exe"
    Delete "$TEMP\wp-assistant-old-$0.exe"
  ${EndIf}
  ClearErrors
  Pop $0
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro WPA_MAKE_ROOM
!macroend

; The start at login. An installer that replaces an older version starts the uninstaller in its own folder ($EXEDIR; one that
; a person starts copies itself to another place first). It deletes the entry, which has to stay then.
Var AutostartCommand

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro WPA_MAKE_ROOM
  ReadRegStr $AutostartCommand HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $EXEDIR == $INSTDIR
  ${AndIf} $AutostartCommand != ""
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" $AutostartCommand
  ${EndIf}
!macroend

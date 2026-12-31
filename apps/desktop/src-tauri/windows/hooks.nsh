; Additions to the installer of Tauri (bundle.windows.nsis.installerHooks). Its own steps are in installer.nsi of tauri-bundler.

; Agents keep wp-assistant.exe running, and it may be changing a site at this moment. Windows does not let a running program
; be replaced or deleted, but moved within its drive: it goes on until its agent ends it, and is deleted by a later
; installation. Before that the installer asks whether it may close the app, because after "Cancel" everything has to be there.
!macro WPA_MAKE_ROOM
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  Delete "$TEMP\wp-assistant-old-*.exe"
  Delete "$INSTDIR\wp-assistant-old-*.exe"
  ${If} ${FileExists} "$INSTDIR\wp-assistant.exe"
    StrCpy $1 $TEMP 2
    StrCpy $2 $INSTDIR 2
    ${If} $1 == $2
      StrCpy $1 $TEMP
    ${Else}
      StrCpy $1 $INSTDIR
    ${EndIf}
    System::Call 'kernel32::GetTickCount() i .r0'
    Rename "$INSTDIR\wp-assistant.exe" "$1\wp-assistant-old-$0.exe"
    Delete "$1\wp-assistant-old-$0.exe"
  ${EndIf}
  ClearErrors
!macroend

!macro NSIS_HOOK_PREINSTALL
  !insertmacro WPA_MAKE_ROOM
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  !insertmacro WPA_MAKE_ROOM
!macroend

; The start at login. With its window, the installer offers to remove the older version first, whose uninstaller deletes the
; entry. So the installer notes it before its first page and puts it back when the new version is there. (Without a window it
; never starts the uninstaller.)
Var AutostartCommand

!define MUI_CUSTOMFUNCTION_GUIINIT NoteAutostart
Function NoteAutostart
  ReadRegStr $AutostartCommand HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WP-Assistent"
FunctionEnd

!macro NSIS_HOOK_POSTINSTALL
  ${If} $AutostartCommand != ""
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "WP-Assistent" $AutostartCommand
  ${EndIf}
!macroend

Unicode true
Name "Voice Bridge"
Icon "${__FILEDIR__}\..\desktop\ui\src-tauri\icons\icon.ico"
OutFile "${INSTALLER}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
ShowInstDetails show
!include "FileFunc.nsh"

Page instfiles

Section "Install"
    InitPluginsDir
    SetOutPath "$PLUGINSDIR\VoiceBridge"
    File /r "${PAYLOAD}\*"
    ${GetParameters} $0
    ClearErrors
    ${GetOptions} "$0" "/CHECKONLY" $1
    IfErrors install
    StrCpy $2 "-CheckOnly"
    Goto run
  install:
    StrCpy $2 ""
    IfSilent 0 run
    StrCpy $2 "-NoLaunch"
  run:
    ClearErrors
    ExecWait '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -STA -ExecutionPolicy Bypass -File "$OUTDIR\setup.ps1" $2' $3
    IfErrors fail
    IntCmp $3 0 done fail fail
  fail:
    SetErrorLevel 1
    DetailPrint "Voice Bridge Setup failed. Extract the setup ZIP and run setup.cmd for detailed diagnostics."
    Abort
  done:
    SetErrorLevel 0
SectionEnd

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PhierDL"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "PhierDL"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\dev.phierdl.app"
!macroend

!macro NSIS_HOOK_POSTINSTALL
  WriteRegStr HKCU "Software\Classes\magnet" "" "URL:Magnet Protocol"
  WriteRegStr HKCU "Software\Classes\magnet" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\magnet\DefaultIcon" "" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\magnet\shell\open\command" "" '"$INSTDIR\phierdl-desktop.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet" "" "URL:Magnet Protocol"
  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet\Application" "ApplicationName" "PhierDL"
  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet\Application" "ApplicationIcon" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet\DefaultIcon" "" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\PhierDL.Magnet\shell\open\command" "" '"$INSTDIR\phierdl-desktop.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\.torrent" "" "PhierDL.Torrent"
  WriteRegStr HKCU "Software\Classes\.torrent" "Content Type" "application/x-bittorrent"
  WriteRegStr HKCU "Software\Classes\.torrent\OpenWithProgids" "PhierDL.Torrent" ""
  WriteRegStr HKCU "Software\Classes\PhierDL.Torrent" "" "BitTorrent File"
  WriteRegStr HKCU "Software\Classes\PhierDL.Torrent\Application" "ApplicationName" "PhierDL"
  WriteRegStr HKCU "Software\Classes\PhierDL.Torrent\Application" "ApplicationIcon" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\PhierDL.Torrent\DefaultIcon" "" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\PhierDL.Torrent\shell\open\command" "" '"$INSTDIR\phierdl-desktop.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\Applications\phierdl-desktop.exe" "FriendlyAppName" "PhierDL"
  WriteRegStr HKCU "Software\Classes\Applications\phierdl-desktop.exe\DefaultIcon" "" "$INSTDIR\phierdl-desktop.exe,0"
  WriteRegStr HKCU "Software\Classes\Applications\phierdl-desktop.exe\shell\open\command" "" '"$INSTDIR\phierdl-desktop.exe" "%1"'
  WriteRegStr HKCU "Software\Classes\Applications\phierdl-desktop.exe\SupportedTypes" ".torrent" ""

  WriteRegStr HKCU "Software\PhierDL\Capabilities" "ApplicationName" "PhierDL"
  WriteRegStr HKCU "Software\PhierDL\Capabilities" "ApplicationDescription" "Fast, local-first Rust download manager with native BitTorrent support."
  WriteRegStr HKCU "Software\PhierDL\Capabilities\FileAssociations" ".torrent" "PhierDL.Torrent"
  WriteRegStr HKCU "Software\PhierDL\Capabilities\URLAssociations" "magnet" "PhierDL.Magnet"
  WriteRegStr HKCU "Software\RegisteredApplications" "PhierDL" "Software\PhierDL\Capabilities"
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "PhierDL"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "PhierDL"
  DeleteRegKey HKCU "Software\Classes\AppUserModelId\dev.phierdl.app"
  DeleteRegValue HKCU "Software\Classes\.torrent\OpenWithProgids" "PhierDL.Torrent"
  DeleteRegKey HKCU "Software\Classes\PhierDL.Torrent"
  DeleteRegKey HKCU "Software\Classes\PhierDL.Magnet"
  DeleteRegKey HKCU "Software\Classes\Applications\phierdl-desktop.exe"
  DeleteRegValue HKCU "Software\RegisteredApplications" "PhierDL"
  DeleteRegKey HKCU "Software\PhierDL"
!macroend

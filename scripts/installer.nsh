; Lists Goldenrod under "Open with" for screenplay formats that belong to other programs too.
!macro customInstall
  WriteRegStr SHELL_CONTEXT "Software\Classes\Goldenrod.Screenplay" "" "Screenplay"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Goldenrod.Screenplay\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHELL_CONTEXT "Software\Classes\Goldenrod.Screenplay\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr SHELL_CONTEXT "Software\Classes\.fdx\OpenWithProgids" "Goldenrod.Screenplay" ""
  WriteRegStr SHELL_CONTEXT "Software\Classes\.fountain\OpenWithProgids" "Goldenrod.Screenplay" ""
!macroend
!macro customUnInstall
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.fdx\OpenWithProgids" "Goldenrod.Screenplay"
  DeleteRegValue SHELL_CONTEXT "Software\Classes\.fountain\OpenWithProgids" "Goldenrod.Screenplay"
  DeleteRegKey SHELL_CONTEXT "Software\Classes\Goldenrod.Screenplay"
!macroend

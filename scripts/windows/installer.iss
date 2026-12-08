[Setup]
AppId=CanvasProDesktop
AppName=Canvas Pro
AppVersion={#AppVersion}
AppPublisher=Solomon Magembe
DefaultDirName={localappdata}\Programs\Canvas Pro
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#Output}
OutputBaseFilename=Canvas-Pro-{#AppVersion}-windows-x64
Compression=lzma2/fast
SolidCompression=yes
SetupIconFile={#Runtime}\CanvasPro.ico
UninstallDisplayIcon={app}\CanvasPro.ico
CloseApplications=yes
RestartApplications=no
[Files]
Source: "{#Runtime}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
[Icons]
Name: "{userprograms}\Canvas Pro"; Filename: "{app}\Canvas Pro.exe"; IconFilename: "{app}\CanvasPro.ico"
[Registry]
Root: HKCU; Subkey: "Software\Google\Chrome\NativeMessagingHosts\com.canvaspro.capture"; ValueType: string; ValueData: "{app}\native-host.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Chromium\NativeMessagingHosts\com.canvaspro.capture"; ValueType: string; ValueData: "{app}\native-host.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\imput\Helium\NativeMessagingHosts\com.canvaspro.capture"; ValueType: string; ValueData: "{app}\native-host.json"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Microsoft\Edge\NativeMessagingHosts\com.canvaspro.capture"; ValueType: string; ValueData: "{app}\native-host.json"; Flags: uninsdeletekey
[Run]
Filename: "{app}\Canvas Pro.exe"; Description: "Open Canvas Pro"; Flags: nowait postinstall skipifsilent
Filename: "{app}\Canvas Pro.exe"; Flags: nowait skipifnotsilent; Check: IsCanvasUpdate
[Code]
function IsCanvasUpdate: Boolean;
begin
  Result := ExpandConstant('{param:CANVASUPDATE|0}') = '1';
end;

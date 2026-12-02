; ============================================================================
; ZOREN AI Video Localization Studio — Inno Setup 6 Installer Script
; ============================================================================
; Tao bo cai dat Windows 1-click: ZOREN_AI_Studio_Setup.exe
; Yeu cau: Cai Inno Setup 6 (https://jrsoftware.org/isinfo.php) va chay:
;   powershell -ExecutionPolicy Bypass -File packaging\build_exe.ps1
; ============================================================================

#define MyAppName "ZOREN AI Video Studio"
#define MyAppVersion "2.1.0"
#define MyAppPublisher "ZOREN AI Studio"
#define MyAppExeName "ZOREN_Studio.exe"

[Setup]
AppId={{8E2D4C9A-7B11-4F36-9B62-4C2E9A3F8E10}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\ZOREN_AI_Studio
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir=..\dist_exe
OutputBaseFilename=ZOREN_AI_Studio_Setup
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a &desktop shortcut for ZOREN AI Studio"; GroupDescription: "Additional icons:"

[Files]
; Compiled Windows Launcher (.exe)
Source: "..\dist_exe\ZOREN_Studio.exe"; DestDir: "{app}"; Flags: ignoreversion

; Backend production build + scripts + env template
Source: "..\backend\dist\*"; DestDir: "{app}\backend\dist"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\backend\scripts\ai_media_processor.py"; DestDir: "{app}\backend\scripts"; Flags: ignoreversion
Source: "..\backend\package.json"; DestDir: "{app}\backend"; Flags: ignoreversion
Source: "..\backend\.env.example"; DestDir: "{app}\backend"; Flags: ignoreversion

; Frontend production build + env template
Source: "..\frontend\.next\*"; DestDir: "{app}\frontend\.next"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\frontend\public\*"; DestDir: "{app}\frontend\public"; Flags: ignoreversion recursesubdirs createallsubdirs skipifsourcedoesntexist
Source: "..\frontend\package.json"; DestDir: "{app}\frontend"; Flags: ignoreversion
Source: "..\frontend\next.config.mjs"; DestDir: "{app}\frontend"; Flags: ignoreversion
Source: "..\frontend\.env.example"; DestDir: "{app}\frontend"; Flags: ignoreversion

; Standalone Batch Folder Dubbing Pipeline
Source: "..\dubbing_pipeline\*.py"; DestDir: "{app}\dubbing_pipeline"; Flags: ignoreversion
Source: "..\dubbing_pipeline\README.md"; DestDir: "{app}\dubbing_pipeline"; Flags: ignoreversion

; Database schema & Deployment Guide
Source: "..\Data\co-so-du-lieu-saas-ai.sql"; DestDir: "{app}\Data"; Flags: ignoreversion
Source: "..\DEPLOY.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Launch {#MyAppName}"; Flags: nowait postinstall skipifsilent

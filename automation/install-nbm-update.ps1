param([string]$MessagePath='', [string]$WorkbookPath='')
$ErrorActionPreference='Stop'
$sourceRoot=Split-Path $PSScriptRoot -Parent
$installRoot='C:\System project\wafer_strip_mapping_app'
$folder='C:\System project\QA System File uploader\Sandisk NBM report'
$backupTag='.before-nbm-'+(Get-Date -Format 'yyyyMMdd-HHmmss')
$files=@('automation/auto-mail-server.cjs','automation/collect-outlook.ps1','automation/Save-Sandisk-NBM.vbs','automation/nbm-cloud-sync.cjs','automation/import-nbm-once.mjs','shared/auto-mail-client.js','shared/report-history.js','shared/trend-selection.js','shared/qa-cloud.js','shared/issue-core.js','shared/firebase-config.js','shared/common.css','shared/trend-report.css','shared/qa-navigation.css','apps/customer-reports/index.html','apps/customer-reports/report.js','apps/customer-reports/nbm-core.js','apps/customer-reports/nbm-view.js')
foreach($relative in $files){
 $source=Join-Path $sourceRoot $relative
 $target=[IO.Path]::GetFullPath((Join-Path $installRoot $relative))
 if(!$target.StartsWith($installRoot+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Install target outside specified app folder'}
 [IO.Directory]::CreateDirectory((Split-Path $target -Parent))|Out-Null
 if(Test-Path -LiteralPath $target){Copy-Item -LiteralPath $target -Destination ($target+$backupTag)}
 Copy-Item -LiteralPath $source -Destination $target -Force
}
[IO.Directory]::CreateDirectory($folder)|Out-Null
if($MessagePath){
 & cscript.exe //NoLogo (Join-Path $installRoot 'automation/Save-Sandisk-NBM.vbs') $MessagePath $folder
 if($LASTEXITCODE -ne 0){throw 'VBS attachment extraction failed'}
 if($WorkbookPath){
  $saved=Join-Path $folder ([IO.Path]::GetFileName($WorkbookPath))
  if((Get-FileHash -LiteralPath $saved).Hash -ne (Get-FileHash -LiteralPath $WorkbookPath).Hash){throw 'Extracted attachment differs from the supplied workbook'}
 }
}
Start-Process -FilePath 'wscript.exe' -ArgumentList @('//B','//NoLogo',('"'+(Join-Path $installRoot 'automation/QA-Automail-Start.vbs')+'"')) -WindowStyle Hidden
Write-Output 'NBM collector installed; VBS attachment hash verified; automail restart requested.'

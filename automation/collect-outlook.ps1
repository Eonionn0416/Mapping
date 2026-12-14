﻿param([switch]$Once)
$ErrorActionPreference='Stop'
$base='C:\System project\QA System File uploader'
New-Item -ItemType Directory -Force -Path (Join-Path $base 'MNT PO') | Out-Null
foreach($part in @('Bump','Assy')){New-Item -ItemType Directory -Force -Path (Join-Path $base ('MNT\'+$part)) | Out-Null}
$mutex=[Threading.Mutex]::new($false,'Local\QAOutlookCollector49');if(!$mutex.WaitOne(0)){exit}
New-Item -ItemType Directory -Force -Path (Join-Path $base 'MNT Yield') | Out-Null
function Classify($subject){
 switch -Regex ($subject.Trim()) {
 '^Sandisk NBM Report\s+\d{8}$' {return @('sannbm','Report')}
 '^Long operation cycle time Lot$' {return @('ctlot','Report')}
 '^SCK SIP C Inventory REPORT$' {return @('saninv','Report')}
 '^SCK SAN PCB Inventory\s+\d{4}[/ -]\d{1,2}[/ -]\d{1,2}$' {return @('sanpcb','Report')}
 '^QCT Trigger Limit 1% over Lot List on\s+\d{8}$' {return @('qct','Report')}
 '^ASSEMBLY CYCLE TIME START REPORT\s+\d{8,10}$' {return @('Cycle time','Cycle')}
 '^SCK EQUIP LIST BY LOT\s+\d{8}$' {return @('MC List','Equipment')}
 '^\[\d{4}-\d{2}-\d{2}\]\s*Montage VM Yield Report$' {return @('MNT VM','VM Yield')}
 '^BDR_SCK_FC_ASSY_YIELD_\d{4}$' {return @('Austin Top7','Top 7')}

 '^Montage AOQ report\s*[–—-]\s*\d{8}$' {return @('MNT AOQ','AOQ Report')}
 '^Montage\s*:?\s*Weekly Yield Report for\s+\d{1,2}/\d{1,2}/\d{4}$' {return @('MNT Yield','Weekly Yield')}
 '^MNT\s+Report[_ ](?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)[\x27\u2019]\d{2,4}$' {return @('MNT','CPK Report')}
 '^AUSTIN WIP REPORT\s*[–-]\s*\d{4}-\d{2}-\d{2}\s+\d{2}:?\s*\d{2}$' {return @('Austin WIP & Yield','WIP')}
 '^AUSTIN FT YIELD REPORT\s*[–-]\s*\d{4}-\d{2}-\d{2}\s+\d{2}:?\s*\d{2}$' {return @('Austin WIP & Yield','FT Yield')}
 '^BDR Austin completion & shipment reports$' {return @('Austin WIP & Yield','Austin Shipment')}
 '^AUSTIN FT MERGE COMPLETION\s*[\u2013\u2014-]\s*\d{4}-\d{2}-\d{2}\s+\d{2}:?\s*\d{2}$' {return @('Austin WIP & Yield','FT Merge Completion')}
 '^Austin Weekly Yield Report\s*\d{8}$' {return @('Austin WIP & Yield','Weekly Yield')}
 '^Weekly_MTK_SCK_FC_ASSY_YIELD_\d{4,8}$' {return @('MTK','Assy Yield')}
 '^MTK Assembly OS comparison\s*[-–]\s*\d{4}-\d{2}-\d{2}\s+\d{2}:?\s*\d{2}$' {return @('MTK','OS')}
 '^MTK BIN INFORMATION\s*[-–]\s*\d{4}-\d{2}-\d{2}\s+\d{2}:?\s*\d{2}$' {return @('MTK','BIN')}
 }
}
function MntPart($name){if($name -match '^BUMP[-_ ]MNT'){return 'Bump'};if($name -match '^ASSY[-_ ]MNT'){return 'Assy'};return ''}
function SenderSmtp($mail){
 try {if($mail.SenderEmailType -eq 'EX'){return $mail.Sender.GetExchangeUser().PrimarySmtpAddress.ToLower()};return $mail.SenderEmailAddress.ToLower()}catch{return ''}
}

function SaveYieldMail($mail,$kind){
 $root='C:\Users\seungeon.kim\OneDrive - 江苏长电科技股份有限公司\문서\SCK'
 $archive=Join-Path $root '[Customer] MNT\[1] Weekly\Yield report'
 $target=Join-Path $base 'Austin WIP & Yield\Top 7 defect'
 $pattern='^MNT_YLD_RPT_\d+\.CSV$'
 if($kind -in @('sanct','ctlot')){$target=Join-Path $base 'SAN cycle time';$archive=$target;$pattern=if($kind -eq 'ctlot'){'^Cycle_Time_Lot_\d{4}\.csv$'}else{'^Sandisk_Cycle_Time REPORT_\d{8}\.xlsx$'}}
 if($kind -eq 'saninv'){$target=Join-Path $base 'Sandisk Inventory';$archive=$target;$pattern='^Sandisk Inventory Report\d{14}\.xlsx$'}
 if($kind -eq 'sanpcb'){$target=Join-Path $base 'Sandisk Inventory';$archive=$target;$pattern='^SCK_SAN_PCB_INV_\d{8}\.xlsx$'}
 if($kind -eq 'sannbm'){$target=Join-Path $base 'Sandisk NBM report';$archive=$target;$pattern='^NBM Report\s+WW\d{1,2}_\d{6}\.xlsx$'}
 if($kind -eq 'qct'){$target=Join-Path $base 'QCT related';$archive=$target;$pattern='^QCT_Trigger_Limit_1%_over_Lot_List_\d{8}\.csv$'}
 if($kind -eq 'Cycle time'){$target=Join-Path $base 'Cycle time';$archive=$target;$pattern='^ASSY_CT_START_\d+\.csv$'}
 if($kind -eq 'MC List'){$target=Join-Path $base 'MC List';$archive=$target;$pattern='^SCK_EQUIP_LIST_BY_LOT\d+\.csv$'}
 if($kind -eq 'MNT AOQ'){$target=Join-Path $base 'MNT AOQ';$archive=$target;$pattern='^Montage AOQ report[_ -]+(?:\d{8}|\d{6})\.(csv|xlsx|xls)$'}
 if($kind -eq 'MNT Yield'){$target=Join-Path $base 'MNT Yield';$pattern='^YIELD_SCMO31W_\d+\.(csv|xlsx|xls)$'}
 if($kind -eq 'Austin Top7'){$archive=Join-Path $root '[Customer] Austin\[0] Weekly\Auto mail Top7 defect';$pattern='^BDR_SCK_FC_ASSY_YIELD_\d{4}\.xlsx?$'}
 foreach($dir in @($archive,$target) | Select-Object -Unique){[IO.Directory]::CreateDirectory($dir)|Out-Null}
 for($i=1;$i -le $mail.Attachments.Count;$i++){
  $a=$mail.Attachments.Item($i);$name=[IO.Path]::GetFileName($a.FileName);if($name -notmatch $pattern){continue}
  $temp=Join-Path $archive ([guid]::NewGuid().ToString()+'.partial')
  try{
   $a.SaveAsFile($temp);$hash=(Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash
   foreach($dir in @($archive,$target) | Select-Object -Unique){
    $final=Join-Path $dir $name
    if(Test-Path -LiteralPath $final){if((Get-FileHash -LiteralPath $final).Hash -eq $hash){continue};$final=Join-Path $dir ([IO.Path]::GetFileNameWithoutExtension($name)+'_'+$hash.Substring(0,12)+[IO.Path]::GetExtension($name))}
    if(Test-Path -LiteralPath $final){if((Get-FileHash -LiteralPath $final).Hash -eq $hash){continue}}
    Copy-Item -LiteralPath $temp -Destination $final
    @{receivedAt=$mail.ReceivedTime.ToUniversalTime().ToString('o');subject=$mail.Subject} | ConvertTo-Json | Set-Content -LiteralPath ($final+'.json') -Encoding UTF8
    Add-Content -LiteralPath (Join-Path $base 'collector.log') -Value ((Get-Date -Format o)+' SAVED '+$kind+' / '+$final)
   }
  }finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
 }
}


function SaveCSRMail($mail){
 if($mail.Class -ne 43){return}
 $sender=SenderSmtp $mail
 $dcc=$sender -eq 'mol_dcc_noreply@mediatek.com' -and $mail.Subject -match '^\[MediaTek Online\]\s*\[DCC\]\s*Notification of Document Release'
 $ecsr=$sender -eq 'notesadmin@jcetglobal.com' -and $mail.Subject -match '^eCSR\s+\[SCK-CSR-\d+\]\s*-\s*Pending Parties Review Notification\s*$'
 if(!$dcc -and !$ecsr){return}
 $folder=Join-Path $base 'CSR\DCC';[IO.Directory]::CreateDirectory($folder)|Out-Null
 $body=[string]$mail.Body;$sha=[Security.Cryptography.SHA256]::Create()
 try{$digest=([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($body)))).Replace('-','').ToLower()}finally{$sha.Dispose()}
 $file=Join-Path $folder ('dcc-'+$digest+'.json');if(Test-Path -LiteralPath $file){return}
 $data=@{sender=$sender;subject=[string]$mail.Subject;body=$body;receivedAt=$mail.ReceivedTime.ToUniversalTime().ToString('o')}
 $temp=$file+'.partial';try{$data|ConvertTo-Json -Depth 4|Set-Content -LiteralPath $temp -Encoding UTF8;[IO.File]::Move($temp,$file)}finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
 Add-Content -LiteralPath (Join-Path $base 'collector.log') -Value ((Get-Date -Format o)+' SAVED CSR DCC / '+[IO.Path]::GetFileName($file))
}


function SaveMesHold($mail){
 $subject=[string]$mail.Subject
 if($subject -notmatch '^(?:MES\+\s+Hold Lot Mail\s*$|★?\s*QA Release Lot 통보\b)'){return $false}
 $kind=if($subject -match 'Release'){'release'}else{'hold'}
 $lines=@{}
 foreach($line in ([string]$mail.Body -split '\r?\n')){
  if($line -match '^\s*([^:]+?)\s*:\s*(.*?)\s*$'){$lines[$Matches[1]]=$Matches[2]}
 }
 $start=if($kind -eq 'hold'){$lines['Hold Date']}else{$lines['Hold Time']}
 $stamp=([string]$start) -replace '\D',''
 $lot=([string]$lines['Lot_ID']).Trim()
 if(!$lot -or !$lines['Customer'] -or $stamp.Length -ne 14){throw "MES Hold body missing Lot/customer/date"}
 $event=[ordered]@{kind=$kind;customer=$lines['Customer'];lot=$lot;start=$stamp;end=([string]$lines['Release Time'] -replace '\D','');device=$(if($lines['Device']){$lines['Device']}else{$lines['Cust Device']});operation=$lines['Operation'];package=$lines['Package'];qty=$lines["Out q'ty"];inputQty=$lines["In q'ty"];reason=$lines['Hold Desc'];code=$lines['Hold Code'];comment=$lines['Release Comment']}
 if($kind -eq 'release' -and $event.end.Length -ne 14){throw "MES release time missing"}
 $json=$event|ConvertTo-Json -Compress
 $sha=[Security.Cryptography.SHA256]::Create()
 try{$id=[BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($json))).Replace('-','').ToLowerInvariant()}finally{$sha.Dispose()}
 $dir=Join-Path $base 'MES Hold';[IO.Directory]::CreateDirectory($dir)|Out-Null
 $path=Join-Path $dir ("mes-"+$id+".json")
 if(!(Test-Path -LiteralPath $path)){
 $tmp=Join-Path $dir ([guid]::NewGuid().ToString()+'.partial')
 [IO.File]::WriteAllText($tmp,$json);[IO.File]::Move($tmp,$path)
 }
 return $true
}

function SaveMail($mail){
 if($mail.Class -eq 43 -and (SaveMesHold $mail)){return}
 SaveCSRMail $mail
 if($mail.Class -ne 43){return};$route=Classify $mail.Subject;if(!$route -and (SenderSmtp $mail) -eq 'anne.li@montage-tech.com'){$route=@('MNT PO','Orders')};if(!$route){foreach($attachment in $mail.Attachments){if($attachment.FileName -match '^Sandisk_Cycle_Time REPORT_\d{8}\.xlsx$'){$route=@('sanct','Report');break}}};if(!$route){return}
 if($route[0] -notin @('MNT','MNT PO','MNT Yield','MNT VM','MNT AOQ','sanct','ctlot','saninv','sanpcb','sannbm','qct','Austin Top7','MC List','Cycle time') -and $mail.ReceivedTime -lt (Get-Date).AddDays(-30)){return}
 if($route[0] -in @('MNT Yield','MNT VM','MNT AOQ','sanct','ctlot','saninv','sanpcb','sannbm','qct','Austin Top7','MC List','Cycle time')){SaveYieldMail $mail $route[0];return}
 $received=$mail.ReceivedTime.ToString('yyyyMMdd_HHmmss');$dest=Join-Path $base ($route[0]+'\'+$route[1]+'\'+$received)
 for($i=1;$i -le $mail.Attachments.Count;$i++){
  $a=$mail.Attachments.Item($i);$name=[IO.Path]::GetFileName($a.FileName);if($route[0] -eq 'MNT Yield'){if($name -notmatch '\.(csv|xlsx|xls)$'){continue};$dest=Join-Path $base 'MNT Yield'}elseif($name -notmatch '\.xlsx?$'){continue}
  if($route[0] -eq 'MNT PO' -and $name -notmatch '^[ME]PRO[-_ ]?\d.*\.xlsx?$'){continue}
  if($route[0] -eq 'MNT'){$part=MntPart $name;if(!$part){Add-Content (Join-Path $base 'collector.log') ((Get-Date -Format o)+' SKIP MNT attachment type unknown: '+$name);continue};$dest=Join-Path $base ('MNT\'+$part)}
  if($route[1] -eq 'Austin Shipment' -and $name -notmatch '^completion-FT-\d{8}(?:\d{4})?\.xlsx$'){continue}
  if($route[1] -eq 'FT Merge Completion' -and $name -notmatch '^FT_MERGE_COMPLETION_\d{8}\.xlsx$'){continue}
  New-Item -ItemType Directory -Force $dest | Out-Null
  $temp=Join-Path $dest ([guid]::NewGuid().ToString()+'.partial');try{$a.SaveAsFile($temp);$hash=(Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash;$final=Join-Path $dest $name
  if(Test-Path -LiteralPath $final){if((Get-FileHash -LiteralPath $final).Hash -eq $hash){Remove-Item -LiteralPath $temp;continue};$final=Join-Path $dest ([IO.Path]::GetFileNameWithoutExtension($name)+'_'+$hash.Substring(0,12)+[IO.Path]::GetExtension($name))}
  if(Test-Path -LiteralPath $final){if((Get-FileHash -LiteralPath $final).Hash -eq $hash){Remove-Item -LiteralPath $temp;continue}}
  Move-Item -LiteralPath $temp -Destination $final;if($route[0] -eq 'MNT PO'){@{receivedAt=$mail.ReceivedTime.ToUniversalTime().ToString('o');subject=$mail.Subject;sender=(SenderSmtp $mail)} | ConvertTo-Json | Set-Content -LiteralPath ($final+'.json') -Encoding UTF8};Add-Content -LiteralPath (Join-Path $base 'collector.log') -Value ((Get-Date -Format o)+' SAVED '+$mail.Subject+' / '+$name)
  }finally{if(Test-Path -LiteralPath $temp){Remove-Item -LiteralPath $temp}}
 }
}
function AllFolders($folder){$folder;foreach($child in $folder.Folders){AllFolders $child}}
function FindAuto($folder){if(($folder.Name -replace '\s','') -match '^AUTOMAIL/PERSONAL\d*$' -or ($folder.Name -replace '\s','') -in @('AUTOMAIL/PERSONAL','Automail','MESPlusHoldLot','MES+HoldLot','SCK-QSE/PQA/IT','CUS-MNT(Montage)','CUS-MTK/MSL(MediaTek)','PO')){$folder};foreach($child in $folder.Folders){FindAuto $child}}
Add-Content -LiteralPath (Join-Path $base 'collector.log') -Value ((Get-Date -Format o)+' START v118 CSR + Weekly Yield + VM + Austin Top7; AUTO MAIL numeric suffix supported')
try{do{try{
 $app=[Runtime.InteropServices.Marshal]::GetActiveObject('Outlook.Application');$ns=$app.GetNamespace('MAPI');$folders=@();foreach($store in $ns.Stores){try{$inbox=$store.GetDefaultFolder(6);$folders+=,$inbox;$folders+=@(FindAuto ($store.GetRootFolder()))}catch{}}
 foreach($store in $ns.Stores){foreach($folder in @(AllFolders ($store.GetRootFolder()))){try{$poItems=$folder.Items.Restrict("[SenderEmailAddress] = 'anne.li@montage-tech.com' AND [ReceivedTime] >= '"+(Get-Date).AddDays(-90).ToString('MM/dd/yyyy hh:mm tt',[Globalization.CultureInfo]::InvariantCulture)+"'");for($j=$poItems.Count;$j -ge 1;$j--){SaveMail $poItems.Item($j)}}catch{Add-Content (Join-Path $base 'collector.log') ((Get-Date -Format o)+' PO scan: '+$folder.Name+' '+$_.Exception.Message)}}}
 foreach($folder in $folders){$items=$folder.Items.Restrict("[ReceivedTime] >= '"+(Get-Date).AddDays(-90).ToString('MM/dd/yyyy hh:mm tt',[Globalization.CultureInfo]::InvariantCulture)+"'");for($i=$items.Count;$i -ge 1;$i--){try{SaveMail $items.Item($i)}catch{Add-Content (Join-Path $base 'collector.log') ((Get-Date -Format o)+' ERROR '+$_.Exception.Message)}}}
 }catch{Add-Content (Join-Path $base 'collector.log') ((Get-Date -Format o)+' WAIT '+$_.Exception.Message)}
 if(!$Once){Start-Sleep -Seconds 60}
}while(!$Once)}finally{$mutex.ReleaseMutex();$mutex.Dispose()}

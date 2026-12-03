Option Explicit
Dim app, mail, ns, fs, subjectPattern, filePattern, attachment, target, count
If WScript.Arguments.Count <> 2 Then WScript.Quit 2
Set fs=CreateObject("Scripting.FileSystemObject")
target=fs.GetAbsolutePathName(WScript.Arguments(1))
If Not fs.FolderExists(target) Then fs.CreateFolder target
Set subjectPattern=New RegExp
subjectPattern.Pattern="^Sandisk NBM Report\s+\d{8}$"
subjectPattern.IgnoreCase=True
Set filePattern=New RegExp
filePattern.Pattern="^NBM Report\s+WW\d{1,2}_\d{6}\.xlsx$"
filePattern.IgnoreCase=True
Set app=CreateObject("Outlook.Application")
Set ns=app.GetNamespace("MAPI")
Set mail=ns.OpenSharedItem(fs.GetAbsolutePathName(WScript.Arguments(0)))
If Not subjectPattern.Test(mail.Subject) Then WScript.Quit 3
count=0
For Each attachment In mail.Attachments
 If filePattern.Test(fs.GetFileName(attachment.FileName)) Then
  Dim destination
  destination=fs.BuildPath(target,fs.GetFileName(attachment.FileName))
  If Not fs.FileExists(destination) Then attachment.SaveAsFile destination
  count=count+1
 End If
Next
mail.Close 1
If count=0 Then WScript.Quit 4
WScript.Echo "NBM attachment saved: " & count

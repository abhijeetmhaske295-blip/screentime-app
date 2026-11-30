Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = "C:\study all language\screentime"
shell.Run """C:\study all language\screentime\start_dashboard.bat""", 0, False
WScript.Sleep 15000
shell.Run "http://localhost:5173/", 1, False

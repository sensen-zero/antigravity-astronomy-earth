' Silent runner for Windows Task Scheduler (prevents terminal window flash during 10-min real-time native 2K static 3D Earth sync; zero fake oscillation; 0 AI tokens)
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run "node """ & dir & "\update-earth.mjs""", 0, False

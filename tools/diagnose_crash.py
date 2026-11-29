import subprocess
import sys

ps_script = """
Get-WinEvent -FilterHashtable @{LogName='Application'; StartTime=(Get-Date).AddMinutes(-20)} -ErrorAction SilentlyContinue | 
    Where-Object { $_.LevelDisplayName -match 'Error|Warning' } |
    Select-Object -First 10 TimeCreated, Id, LevelDisplayName, Message | 
    Format-List
"""
res = subprocess.run(["powershell", "-NoProfile", "-Command", ps_script], capture_output=True, text=True)
print("STDOUT:\n", res.stdout)
print("STDERR:\n", res.stderr)

import subprocess

script = """
Get-Process | Where-Object { $_.ProcessName -match 'node|cmd' } | Select-Object Id, ProcessName, StartTime, TotalProcessorTime
"""
res = subprocess.run(["powershell", "-NoProfile", "-Command", script], capture_output=True, text=True)
print(res.stdout)

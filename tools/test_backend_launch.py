import os
import shutil
import subprocess
import time

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
LOGS_DIR = os.path.join(BACKEND_DIR, "storage", "logs")
os.makedirs(LOGS_DIR, exist_ok=True)
log_file = os.path.join(LOGS_DIR, "backend_debug.log")

node_exe = shutil.which("node") or "node"
with open(log_file, "w", encoding="utf-8") as lf:
    proc = subprocess.Popen([node_exe, "dist/main.js"], cwd=BACKEND_DIR, stdout=lf, stderr=lf)
    print("Launched backend PID:", proc.pid)

time.sleep(4)
try:
    with open(log_file, "r", encoding="utf-8", errors="ignore") as f:
        print("Log content:\n", f.read())
except Exception as e:
    print("Error reading log:", e)

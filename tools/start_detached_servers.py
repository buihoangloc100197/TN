import os
import shutil
import subprocess
import time
import urllib.request

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
FRONTEND_DIR = os.path.join(ROOT_DIR, "frontend")
LOGS_DIR = os.path.join(BACKEND_DIR, "storage", "logs")
os.makedirs(LOGS_DIR, exist_ok=True)

backend_log = open(os.path.join(LOGS_DIR, "backend.log"), "a", encoding="utf-8")
frontend_log = open(os.path.join(LOGS_DIR, "frontend.log"), "a", encoding="utf-8")

DETACHED_FLAGS = (0x00000008 | 0x00000200) if os.name == "nt" else 0


def is_port_open(port: int) -> bool:
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=1)
        return True
    except Exception as e:
        return hasattr(e, "code")


if not is_port_open(4000):
    print("Starting backend...")
    node_exe = shutil.which("node") or "node"
    p_backend = subprocess.Popen(
        [node_exe, "dist/main.js"],
        cwd=BACKEND_DIR,
        stdout=backend_log,
        stderr=backend_log,
        creationflags=DETACHED_FLAGS,
        close_fds=True,
    )
    print(f"Backend launched with PID {p_backend.pid}")
else:
    print("Backend is already running on port 4000")

if not is_port_open(3000):
    print("Starting frontend...")
    npm_cmd = shutil.which("npm.cmd" if os.name == "nt" else "npm") or "npm"
    p_frontend = subprocess.Popen(
        [npm_cmd, "run", "start"],
        cwd=FRONTEND_DIR,
        stdout=frontend_log,
        stderr=frontend_log,
        creationflags=DETACHED_FLAGS,
        close_fds=True,
    )
    print(f"Frontend launched with PID {p_frontend.pid}")
else:
    print("Frontend is already running on port 3000")

for _ in range(10):
    if is_port_open(4000) and is_port_open(3000):
        print("Both Backend (4000) and Frontend (3000) are UP and verified!")
        break
    time.sleep(1)

print(f"Final status - Backend (4000): {is_port_open(4000)}, Frontend (3000): {is_port_open(3000)}")

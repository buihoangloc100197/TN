import os
import sys
import time
import json
import shutil
import socket
import subprocess
import urllib.request
import urllib.error

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BACKEND_DIR = os.path.join(ROOT_DIR, "backend")
FRONTEND_DIR = os.path.join(ROOT_DIR, "frontend")
STORAGE_DIR = os.path.join(BACKEND_DIR, "storage")
LOGS_DIR = os.path.join(STORAGE_DIR, "logs")
os.makedirs(LOGS_DIR, exist_ok=True)

SUPERVISOR_LOG = os.path.join(LOGS_DIR, "supervisor.log")
STATUS_FILE = os.path.join(LOGS_DIR, "daemon_status.json")
STOP_FILE = os.path.join(STORAGE_DIR, "STOP_SERVERS")
LOCK_FILE = os.path.join(STORAGE_DIR, "daemon.lock")

NODE_EXE = shutil.which("node") or "node"
NEXT_BIN = os.path.join(FRONTEND_DIR, "node_modules", "next", "dist", "bin", "next")
CREATE_FLAGS = 0x08000000 | 0x00000200  # CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP (keep stdin pipe open for Next.js)

# Trim oversized/corrupt log file on fresh start so logs stay clean UTF-8
if os.path.exists(SUPERVISOR_LOG) and os.path.getsize(SUPERVISOR_LOG) > 1024 * 1024:
    try:
        os.remove(SUPERVISOR_LOG)
    except Exception:
        pass

# Logging helper
def log(msg):
    ts = time.strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] {msg}\n"
    try:
        with open(SUPERVISOR_LOG, "a", encoding="utf-8") as f:
            f.write(line)
    except Exception:
        pass

# Check if another supervisor is already running
if os.path.exists(LOCK_FILE):
    try:
        with open(LOCK_FILE, "r") as f:
            old_pid = int(f.read().strip())
        # Check if old_pid is running
        res = subprocess.run(["tasklist", "/FI", f"PID eq {old_pid}"], capture_output=True, text=True)
        if str(old_pid) in res.stdout:
            log(f"Supervisor already running with PID {old_pid}. Exiting.")
            sys.exit(0)
    except Exception:
        pass

# Write current PID to lock file
with open(LOCK_FILE, "w") as f:
    f.write(str(os.getpid()))

log(f"=== ZOREN Supervisor Started (PID {os.getpid()}) ===")

# Check port via socket connect
def is_port_listening(port):
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.settimeout(1.5)
    try:
        s.connect(('127.0.0.1', port))
        s.close()
        return True
    except Exception:
        return False

# Check HTTP health with generous timeout for Next.js cold compile
def check_http_alive(url, timeout=10.0):
    try:
        req = urllib.request.Request(url, headers={'User-Agent': 'ZorenSupervisor/1.0'})
        res = urllib.request.urlopen(req, timeout=timeout)
        return True, res.status
    except urllib.error.HTTPError as e:
        # Any HTTP error (401, 404, etc.) means the HTTP server is running and responding
        return True, e.code
    except Exception as e:
        return False, str(e)

def kill_process_tree(proc):
    if not proc:
        return
    try:
        subprocess.run(
            ["taskkill", "/PID", str(proc.pid), "/T", "/F"],
            capture_output=True,
            creationflags=0x08000000
        )
    except Exception:
        try:
            proc.terminate()
        except Exception:
            pass

p_backend = None
p_frontend = None
backend_failures = 0
frontend_failures = 0
frontend_started_at = 0.0

def start_backend():
    global p_backend
    log("Starting ZOREN Backend (port 4000)...")
    out_file = open(os.path.join(LOGS_DIR, "backend.log"), "a", encoding="utf-8")
    env = os.environ.copy()
    env.setdefault("PORT", "4000")
    p_backend = subprocess.Popen(
        [NODE_EXE, "dist/main.js"],
        cwd=BACKEND_DIR,
        stdin=subprocess.PIPE,
        stdout=out_file,
        stderr=out_file,
        env=env,
        creationflags=CREATE_FLAGS
    )
    out_file.close()
    log(f"Backend started with PID {p_backend.pid}")

def start_frontend():
    global p_frontend, frontend_started_at
    log("Starting ZOREN Frontend (port 3000)...")
    out_file = open(os.path.join(LOGS_DIR, "frontend.log"), "a", encoding="utf-8")
    env = os.environ.copy()
    env.setdefault("PORT", "3000")
    p_frontend = subprocess.Popen(
        [NODE_EXE, NEXT_BIN, "start", "-p", "3000"],
        cwd=FRONTEND_DIR,
        stdin=subprocess.PIPE,
        stdout=out_file,
        stderr=out_file,
        env=env,
        creationflags=CREATE_FLAGS
    )
    out_file.close()
    frontend_started_at = time.time()
    log(f"Frontend started with PID {p_frontend.pid}")

try:
    while True:
        if os.path.exists(STOP_FILE):
            log("STOP_SERVERS file detected. Shutting down...")
            kill_process_tree(p_backend)
            kill_process_tree(p_frontend)
            if os.path.exists(LOCK_FILE): os.remove(LOCK_FILE)
            if os.path.exists(STOP_FILE): os.remove(STOP_FILE)
            break

        # 1. Check Backend
        b_port = is_port_listening(4000)
        b_http, b_code = check_http_alive("http://127.0.0.1:4000/api/v1/auth/me", timeout=6.0)
        if not b_port or not b_http:
            backend_failures += 1
            if not b_port or backend_failures >= 4:
                log(f"Backend down (port={b_port}, http={b_code}, fails={backend_failures}). Restarting...")
                kill_process_tree(p_backend)
                start_backend()
                backend_failures = 0
        else:
            backend_failures = 0

        # 2. Check Frontend (give 45s startup grace + require 6 failures if port still listens)
        f_port = is_port_listening(3000)
        f_http, f_code = check_http_alive("http://127.0.0.1:3000/", timeout=15.0)
        in_grace = (time.time() - frontend_started_at) < 45.0
        if not f_port or not f_http:
            if not in_grace:
                frontend_failures += 1
                if not f_port or frontend_failures >= 6:
                    log(f"Frontend down (port={f_port}, http={f_code}, fails={frontend_failures}). Restarting...")
                    kill_process_tree(p_frontend)
                    start_frontend()
                    frontend_failures = 0
        else:
            frontend_failures = 0

        # Write status file
        status = {
            "supervisor_pid": os.getpid(),
            "last_check": time.strftime("%Y-%m-%d %H:%M:%S"),
            "backend": {"listening": b_port, "http": b_http, "code": str(b_code)},
            "frontend": {"listening": f_port, "http": f_http, "code": str(f_code)}
        }
        try:
            with open(STATUS_FILE, "w", encoding="utf-8") as f:
                json.dump(status, f, indent=2)
        except Exception:
            pass

        time.sleep(5)
except Exception as e:
    log(f"Supervisor encountered unexpected exception: {e}")
    if os.path.exists(LOCK_FILE):
        try: os.remove(LOCK_FILE)
        except Exception: pass

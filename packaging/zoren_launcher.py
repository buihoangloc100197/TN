r"""
ZOREN AI Video Localization Studio — Windows Desktop Launcher (.exe)
--------------------------------------------------------------------
Dong goi thanh file thuc thi doc lap `ZOREN_Studio.exe` bang PyInstaller.
Chuc nang:
  1. Khoi dong / Dung Backend API (:4000) & Frontend Studio (:3000)
  2. Giam sat trang thai truc tiep (Backend, Frontend, Cloudinary)
  3. Mo nhanh giao dien Web Studio (http://localhost:3000/upload)
  4. Chon ca thu muc nhieu video de chay xu ly hang loat FIFO (dubbing_pipeline/batch_folder.py)
"""
from __future__ import annotations

import os
import subprocess
import sys
import threading
import time
import urllib.request
import webbrowser
from pathlib import Path
from typing import Optional

APP_VERSION = "2.1.0"
APP_TITLE = f"ZOREN AI Video Studio v{APP_VERSION}"
BACKEND_URL = "http://127.0.0.1:4000/api/v1/system/health"
FRONTEND_URL = "http://127.0.0.1:3000"


def resolve_project_root() -> Path:
    """Tu dong tim thu muc goc du an khi chay tu .exe hoac tu source .py."""
    candidates = []
    if getattr(sys, "frozen", False):
        exe_dir = Path(sys.executable).resolve().parent
        candidates.extend([exe_dir, exe_dir.parent, exe_dir.parent.parent])
    else:
        script_dir = Path(__file__).resolve().parent
        candidates.extend([script_dir.parent, script_dir, Path.cwd()])

    env_root = os.environ.get("ZOREN_PROJECT_ROOT", "").strip()
    if env_root:
        candidates.insert(0, Path(env_root))

    for cand in candidates:
        if (cand / "backend").is_dir() and (cand / "frontend").is_dir():
            return cand
    return candidates[0] if candidates else Path.cwd()


def http_ping(url: str, timeout: float = 1.5) -> bool:
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            return 200 <= resp.status < 400
    except Exception:
        return False


def main_cli_check() -> int:
    root = resolve_project_root()
    print(f"{APP_TITLE}")
    print(f"PROJECT_ROOT={root}")
    print(f"BACKEND_DIR_OK={(root / 'backend').is_dir()}")
    print(f"FRONTEND_DIR_OK={(root / 'frontend').is_dir()}")
    print(f"BATCH_SCRIPT_OK={(root / 'dubbing_pipeline' / 'batch_folder.py').is_file()}")
    return 0


def launch_gui() -> int:
    import tkinter as tk
    from tkinter import filedialog, messagebox, scrolledtext, ttk

    project_root = resolve_project_root()

    class ZorenStudioApp:
        def __init__(self, root_tk: tk.Tk) -> None:
            self.root = root_tk
            self.root.title(APP_TITLE)
            self.root.geometry("820x580")
            self.root.minsize(760, 520)
            self.root.configure(bg="#090b13")

            self.backend_proc: Optional[subprocess.Popen] = None
            self.frontend_proc: Optional[subprocess.Popen] = None
            self.batch_proc: Optional[subprocess.Popen] = None
            self.closing = False

            self._build_ui()
            self._log(f"San sang. Thu muc du an: {project_root}")
            self._poll_status()
            self.root.protocol("WM_DELETE_WINDOW", self._on_close)

        def _build_ui(self) -> None:
            style = ttk.Style()
            try:
                style.theme_use("clam")
            except Exception:
                pass

            header = tk.Frame(self.root, bg="#111424", padx=16, pady=12)
            header.pack(fill=tk.X)

            tk.Label(
                header,
                text="ZOREN AI VIDEO LOCALIZATION STUDIO",
                fg="#f4f4f5",
                bg="#111424",
                font=("Segoe UI", 14, "bold"),
            ).pack(anchor=tk.W)
            tk.Label(
                header,
                text=f"Desktop Launcher v{APP_VERSION}  |  Thu muc: {project_root}",
                fg="#a1a1aa",
                bg="#111424",
                font=("Segoe UI", 9),
            ).pack(anchor=tk.W, pady=(2, 0))

            # Status strip
            status_frame = tk.Frame(self.root, bg="#090b13", padx=16, pady=10)
            status_frame.pack(fill=tk.X)

            self.lbl_backend = tk.Label(
                status_frame,
                text="● Backend (:4000): Dang kiem tra...",
                fg="#fbbf24",
                bg="#14182b",
                padx=12,
                pady=6,
                font=("Segoe UI", 9, "bold"),
            )
            self.lbl_backend.pack(side=tk.LEFT, padx=(0, 8))

            self.lbl_frontend = tk.Label(
                status_frame,
                text="● Frontend (:3000): Dang kiem tra...",
                fg="#fbbf24",
                bg="#14182b",
                padx=12,
                pady=6,
                font=("Segoe UI", 9, "bold"),
            )
            self.lbl_frontend.pack(side=tk.LEFT, padx=(0, 8))

            # Control buttons
            btn_frame = tk.Frame(self.root, bg="#090b13", padx=16, pady=4)
            btn_frame.pack(fill=tk.X)

            self.btn_start = tk.Button(
                btn_frame,
                text="▶ Khoi dong Studio",
                command=self.start_servers,
                bg="#7c3aed",
                fg="#ffffff",
                activebackground="#6d28d9",
                activeforeground="#ffffff",
                relief=tk.FLAT,
                padx=14,
                pady=8,
                font=("Segoe UI", 9, "bold"),
                cursor="hand2",
            )
            self.btn_start.pack(side=tk.LEFT, padx=(0, 8))

            self.btn_stop = tk.Button(
                btn_frame,
                text="■ Dung May Chu",
                command=self.stop_servers,
                bg="#27272a",
                fg="#f4f4f5",
                activebackground="#3f3f46",
                activeforeground="#ffffff",
                relief=tk.FLAT,
                padx=14,
                pady=8,
                font=("Segoe UI", 9, "bold"),
                cursor="hand2",
            )
            self.btn_stop.pack(side=tk.LEFT, padx=(0, 8))

            self.btn_open = tk.Button(
                btn_frame,
                text="🌐 Mo Web Studio",
                command=lambda: webbrowser.open(f"{FRONTEND_URL}/upload"),
                bg="#059669",
                fg="#ffffff",
                activebackground="#047857",
                activeforeground="#ffffff",
                relief=tk.FLAT,
                padx=14,
                pady=8,
                font=("Segoe UI", 9, "bold"),
                cursor="hand2",
            )
            self.btn_open.pack(side=tk.LEFT, padx=(0, 8))

            self.btn_batch = tk.Button(
                btn_frame,
                text="📁 Xu ly Hang Loat Thu Muc Video",
                command=self.run_batch_folder_dialog,
                bg="#2563eb",
                fg="#ffffff",
                activebackground="#1d4ed8",
                activeforeground="#ffffff",
                relief=tk.FLAT,
                padx=14,
                pady=8,
                font=("Segoe UI", 9, "bold"),
                cursor="hand2",
            )
            self.btn_batch.pack(side=tk.LEFT)

            # Log console
            log_label = tk.Label(
                self.root,
                text="Nhat ky he thong & Hang doi xu ly (Logs):",
                fg="#a1a1aa",
                bg="#090b13",
                font=("Segoe UI", 9),
                padx=16,
            )
            log_label.pack(anchor=tk.W, pady=(10, 2))

            self.log_box = scrolledtext.ScrolledText(
                self.root,
                bg="#0d101c",
                fg="#e4e4e7",
                insertbackground="#ffffff",
                font=("Consolas", 9),
                relief=tk.FLAT,
                padx=10,
                pady=8,
            )
            self.log_box.pack(fill=tk.BOTH, expand=True, padx=16, pady=(0, 14))

        def _log(self, text: str) -> None:
            ts = time.strftime("%H:%M:%S")
            line = f"[{ts}] {text}\n"

            def _append() -> None:
                self.log_box.insert(tk.END, line)
                self.log_box.see(tk.END)

            self.root.after(0, _append)

        def _poll_status(self) -> None:
            if self.closing:
                return

            def _check() -> None:
                be_ok = http_ping(BACKEND_URL)
                fe_ok = http_ping(FRONTEND_URL)

                def _update() -> None:
                    self.lbl_backend.config(
                        text=f"● Backend (:4000): {'DANG CHAY' if be_ok else 'DA DUNG'}",
                        fg="#34d399" if be_ok else "#f87171",
                    )
                    self.lbl_frontend.config(
                        text=f"● Frontend (:3000): {'DANG CHAY' if fe_ok else 'DA DUNG'}",
                        fg="#34d399" if fe_ok else "#f87171",
                    )

                self.root.after(0, _update)

            threading.Thread(target=_check, daemon=True).start()
            self.root.after(3000, self._poll_status)

        def start_servers(self) -> None:
            backend_dir = project_root / "backend"
            frontend_dir = project_root / "frontend"
            if not backend_dir.is_dir() or not frontend_dir.is_dir():
                messagebox.showerror(
                    "Khong tim thay du an",
                    f"Khong tim thay thu muc backend/ hoac frontend/ tai:\n{project_root}",
                )
                return

            creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)

            if not http_ping(BACKEND_URL):
                main_js = backend_dir / "dist" / "main.js"
                if main_js.is_file():
                    self._log("Dang khoi dong Backend API (node dist/main.js)...")
                    self.backend_proc = subprocess.Popen(
                        ["node", "dist/main.js"],
                        cwd=str(backend_dir),
                        creationflags=creationflags,
                    )
                else:
                    self._log("Dang khoi dong Backend API (npm run start:prod)...")
                    self.backend_proc = subprocess.Popen(
                        ["npm.cmd", "run", "start:prod"],
                        cwd=str(backend_dir),
                        creationflags=creationflags,
                    )
            else:
                self._log("Backend (:4000) da dang chay san.")

            if not http_ping(FRONTEND_URL):
                self._log("Dang khoi dong Frontend Studio (Next.js :3000)...")
                self.frontend_proc = subprocess.Popen(
                    ["npm.cmd", "run", "start"],
                    cwd=str(frontend_dir),
                    creationflags=creationflags,
                )
            else:
                self._log("Frontend (:3000) da dang chay san.")

        def stop_servers(self) -> None:
            for name, proc in [("Backend", self.backend_proc), ("Frontend", self.frontend_proc)]:
                if proc and proc.poll() is None:
                    try:
                        proc.terminate()
                        self._log(f"Da gui lenh dung {name}.")
                    except Exception as exc:
                        self._log(f"Loi khi dung {name}: {exc}")
            self.backend_proc = None
            self.frontend_proc = None

        def run_batch_folder_dialog(self) -> None:
            if self.batch_proc and self.batch_proc.poll() is None:
                messagebox.showinfo("Dang xu ly", "Dang co tien trinh xu ly thu muc chay ngam.")
                return

            batch_script = project_root / "dubbing_pipeline" / "batch_folder.py"
            if not batch_script.is_file():
                messagebox.showerror("Thieu script", f"Khong tim thay: {batch_script}")
                return

            in_dir = filedialog.askdirectory(title="Chon thu muc chua cac video can xu ly hang loat")
            if not in_dir:
                return

            out_dir = filedialog.askdirectory(title="Chon thu muc luu ket qua sau khi xu ly")
            if not out_dir:
                out_dir = str(Path(in_dir) / "zoren_output")

            self._log(f"Bat dau xu ly hang loat thu muc: {in_dir} -> {out_dir}")

            def _worker() -> None:
                creationflags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
                cmd = [
                    "python",
                    str(batch_script),
                    "--input-dir",
                    in_dir,
                    "--output-dir",
                    out_dir,
                    "--resume",
                ]
                try:
                    self.batch_proc = subprocess.Popen(
                        cmd,
                        cwd=str(project_root),
                        stdout=subprocess.PIPE,
                        stderr=subprocess.STDOUT,
                        text=True,
                        encoding="utf-8",
                        errors="replace",
                        creationflags=creationflags,
                    )
                    assert self.batch_proc.stdout is not None
                    for line in self.batch_proc.stdout:
                        self._log(line.rstrip())
                    rc = self.batch_proc.wait()
                    self._log(f"Hoan tat xu ly hang loat thu muc (exit code = {rc}).")
                except Exception as exc:
                    self._log(f"Loi chay xu ly hang loat: {exc}")

            threading.Thread(target=_worker, daemon=True).start()

        def _on_close(self) -> None:
            self.closing = True
            self.stop_servers()
            self.root.destroy()

    root_tk = tk.Tk()
    ZorenStudioApp(root_tk)
    root_tk.mainloop()
    return 0


if __name__ == "__main__":
    if "--check" in sys.argv or "--version" in sys.argv:
        raise SystemExit(main_cli_check())
    raise SystemExit(launch_gui())

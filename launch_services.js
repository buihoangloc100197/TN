const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');

const rootDir = 'C:\\Users\\ADMIN\\Desktop\\TN';

// Ensure logs directory exists
const logDir = path.join(rootDir, 'backend', 'storage', 'logs');
fs.mkdirSync(logDir, { recursive: true });

const backendOut = fs.openSync(path.join(logDir, 'backend.log'), 'a');
const frontendOut = fs.openSync(path.join(logDir, 'frontend.log'), 'a');

// 1. Launch Backend NestJS
const backend = spawn('node', ['backend/dist/main.js'], {
  cwd: rootDir,
  detached: true,
  stdio: ['ignore', backendOut, backendOut],
});
backend.unref();

// 2. Launch Frontend Next.js
const frontend = spawn('cmd.exe', ['/c', 'npm', '--prefix', 'frontend', 'run', 'dev'], {
  cwd: rootDir,
  detached: true,
  stdio: ['ignore', frontendOut, frontendOut],
});
frontend.unref();

console.log('Successfully detached backend (PID ' + backend.pid + ') and frontend (PID ' + frontend.pid + ')');
process.exit(0);

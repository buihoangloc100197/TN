const path = require('path');

module.exports = {
  apps: [
    {
      name: 'zoren-backend',
      cwd: path.resolve(__dirname, 'backend'),
      script: 'dist/main.js',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1500M',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.PORT || 4000,
      },
    },
    {
      name: 'zoren-frontend',
      cwd: path.resolve(__dirname, 'frontend'),
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3000',
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: '1G',
      env: {
        NODE_ENV: 'production',
        PORT: process.env.FRONTEND_PORT || 3000,
      },
    },
  ],
};

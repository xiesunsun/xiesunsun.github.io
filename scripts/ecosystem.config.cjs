const path = require('path');

module.exports = {
  apps: [
    {
      name: 'pi-dev-blog',
      script: path.resolve(__dirname, 'serve.js'),
      env: {
        PORT: 3000,
        NODE_ENV: 'production'
      },
      watch: false,
      max_memory_restart: '300M',
      autorestart: true
    }
  ]
};

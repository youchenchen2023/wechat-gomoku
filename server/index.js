'use strict';

const os = require('os');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';

const { server, close } = createApp();

function getLanIps() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const net of list || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push(net.address);
      }
    }
  }
  return ips;
}

server.listen(PORT, HOST, () => {
  console.log('\n木韵五子棋 · 微信联机 H5 服务已启动');
  console.log(`  本机访问: http://localhost:${PORT}`);
  for (const ip of getLanIps()) {
    console.log(`  局域网访问: http://${ip}:${PORT}`);
  }
  console.log('');
});

function shutdown() {
  close().then(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

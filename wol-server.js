// WOL 后端示例：Node.js (Express)
// 运行: npm init -y && npm i express cors && node wol-server.js

const express = require('express');
const cors = require('cors');
const dgram = require('dgram');

const app = express();
const PORT = 3000;

app.use(cors());
app.use(express.json());
app.use(express.static('.'));

// 发送魔术包
function sendMagicPacket(mac, broadcastIp = '255.255.255.255', port = 9) {
  return new Promise((resolve, reject) => {
    // 解析 MAC 地址
    const macBytes = mac.split(':').map(b => parseInt(b, 16));
    if (macBytes.length !== 6 || macBytes.some(isNaN)) {
      return reject(new Error('Invalid MAC address'));
    }

    // 构造魔术包：6 字节 0xFF + 16 次 MAC 地址 = 102 字节
    const packet = Buffer.alloc(102);
    packet.fill(0xff, 0, 6);
    for (let i = 0; i < 16; i++) {
      macBytes.forEach((b, j) => packet[6 + i * 6 + j] = b);
    }

    const client = dgram.createSocket('udp4');
    client.bind(() => {
      client.setBroadcast(true);
      client.send(packet, 0, packet.length, port, broadcastIp, (err) => {
        client.close();
        if (err) reject(err);
        else resolve({ broadcastIp, port, bytes: packet.length });
      });
    });
    client.on('error', reject);
  });
}

app.post('/api/wol', async (req, res) => {
  const { mac, ip, port = 9 } = req.body;

  if (!mac || !/^([0-9A-F]{2}:){5}[0-9A-F]{2}$/i.test(mac)) {
    return res.status(400).json({ success: false, message: 'Invalid MAC format' });
  }

  // 目标 IP：用户指定的广播地址，或默认全网广播
  const targetIp = ip || '255.255.255.255';

  try {
    const result = await sendMagicPacket(mac.toUpperCase(), targetIp, port);
    res.json({ success: true, message: 'Magic packet sent', ...result });
  } catch (err) {
    console.error('WOL error:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

app.listen(PORT, () => {
  console.log(`WOL Server running at http://localhost:${PORT}`);
  console.log(`前端页面: http://localhost:${PORT}/wol.html`);
  console.log(`API: POST http://localhost:${PORT}/api/wol`);
});
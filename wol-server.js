// WOL 后端示例：Node.js (Express)
// 运行: npm init -y && npm i express cors && node wol-server.js

const express = require('express');
const cors = require('cors');
const dgram = require('dgram');
const { execSync } = require('child_process');
const os = require('os');

const app = express();
const PORT = 3456;

app.use(cors());
app.use(express.json());
app.use(express.static('.'));

// 获取本机所在子网
function getLocalSubnet() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        const ip = iface.address;
        const mask = iface.netmask;
        if (ip.startsWith('10.') || ip.startsWith('192.168.') || ip.startsWith('172.')) {
          const ipParts = ip.split('.').map(Number);
          const maskParts = mask.split('.').map(Number);
          const base = ipParts.map((v, i) => v & maskParts[i]);
          const cidr = maskParts.reduce((sum, v) => sum + v.toString(2).split('1').length - 1, 0);
          return { ip, mask, base: base.join('.'), cidr };
        }
      }
    }
  }
  return { ip: '10.0.0.120', base: '10.0.0.0', cidr: 24 }; // 默认
}

// 解析主机名
async function resolveHostname(ip) {
  return new Promise(resolve => {
    require('dns').reverse(ip, (err, hostnames) => {
      resolve(err ? '未知' : (hostnames[0] || '未知'));
    });
  });
}

// 扫描局域网
async function scanNetwork() {
  const { base, cidr, ip: localIp } = getLocalSubnet();
  console.log(`[Scan] 本机 IP: ${localIp}, 子网基址: ${base}`);
  const baseParts = base.split('.').map(Number);
  const results = [];

  // 先 ping 扫描填充 ARP 缓存（并发，分批避免资源耗尽）
  const pingBatch = async (start, end) => {
    const promises = [];
    const { exec } = require('child_process');
    for (let i = start; i <= end; i++) {
      const ip = `${baseParts[0]}.${baseParts[1]}.${baseParts[2]}.${i}`;
      if (ip === localIp) continue;
      promises.push(
        new Promise(resolve => {
          const cmd = process.platform === 'win32' ? `ping -n 1 -w 200 ${ip}` : `ping -c 1 -W 1 ${ip}`;
          exec(cmd, { timeout: 1000 }, () => resolve(ip));
        })
      );
    }
    await Promise.all(promises);
  };
  // 分 4 批扫描
  await pingBatch(1, 64);
  await pingBatch(65, 128);
  await pingBatch(129, 192);
  await pingBatch(193, 254);

  // 读取 ARP 表 - Windows 中文系统需先切换代码页为 UTF-8
  let arpOutput;
  try {
    arpOutput = execSync('chcp 65001 >nul && arp -a', { encoding: 'utf8', timeout: 10000, windowsHide: true });
  } catch {
    return [];
  }

  console.log(`[Scan] ARP 输出长度: ${arpOutput.length} 字符`);
  console.log(`[Scan] ARP 前1000字符:\n${arpOutput.substring(0, 1000)}`);

  // 解析 ARP 输出 - Windows 格式
  const lines = arpOutput.split('\n');
  let currentInterface = '';
  for (const line of lines) {
    const ifaceMatch = line.match(/Interface:\s+([\d.]+)/i);
    if (ifaceMatch) {
      currentInterface = ifaceMatch[1];
      continue;
    }
    // Windows: "  10.0.0.8          7c-2b-e1-12-e8-30     动态"
    // 或: "  10.0.0.8          7c-2b-e1-12-e8-30     dynamic"
    const match = line.match(/^\s*([\d.]+)\s+([0-9a-f-]{17})\s+(\w+)/i);
    if (match) {
      const [, ip, mac, type] = match;
      // 只保留本子网的动态条目
      if (ip.startsWith(`${baseParts[0]}.${baseParts[1]}.${baseParts[2]}.`)) {
        const t = type.toLowerCase();
        if (t === 'dynamic' || t === '动态') {
          results.push({ ip, mac: mac.replace(/-/g, ':').toUpperCase() });
        }
      }
    }
  }

  console.log(`[Scan] 解析到 ${results.length} 个 ARP 条目`);

  // 去重（同 IP 可能出现多次）
  const unique = [];
  const seen = new Set();
  for (const d of results) {
    if (!seen.has(d.ip)) {
      seen.add(d.ip);
      unique.push(d);
    }
  }

  // 并发解析主机名
  const hostnamePromises = unique.map(async d => {
    d.hostname = await resolveHostname(d.ip);
    return d;
  });
  return Promise.all(hostnamePromises);
}

// 扫描 API
app.get('/api/scan', async (req, res) => {
  try {
    console.log('开始扫描局域网...');
    const devices = await scanNetwork();
    console.log(`扫描完成，发现 ${devices.length} 个设备`);
    res.json({ success: true, devices });
  } catch (err) {
    console.error('扫描错误:', err);
    res.status(500).json({ success: false, message: err.message });
  }
});

// 根路径重定向到 wol.html
app.get('/', (req, res) => {
  res.sendFile('wol.html', { root: __dirname });
});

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

app.listen(PORT, '0.0.0.0', () => {
  console.log(`WOL Server running at http://0.0.0.0:${PORT}`);
  console.log(`前端页面: http://localhost:${PORT}/wol.html`);
  console.log(`API: POST http://localhost:${PORT}/api/wol`);
  console.log(`局域网访问: http://<本机IP>:${PORT}/`);
});
# WOL 网络唤醒工具

一个简单的 Web 界面，用于发送 Wake-on-LAN (WOL) 魔术包唤醒局域网设备。

## 功能

- 🎯 **MAC 地址输入与格式化** - 自动大写、补全冒号分隔
- 💾 **设备持久化保存** - 设备名、MAC、目标 IP/端口保存到 localStorage
- 📋 **设备列表管理** - 列表展示、一键回填、删除
- 📡 **发送唤醒包** - 调用后端 API 发送 UDP 广播魔术包
- 🔔 **操作反馈** - Toast 提示成功/失败状态

## 项目结构

```
.
├── wol.html        # 前端页面（单文件，无依赖）
├── wol-server.js   # Node.js 后端示例
└── README.md
```

## 快速开始

### 1. 启动后端服务

```bash
# 安装依赖
npm init -y && npm i express cors

# 启动服务（默认端口 3000）
node wol-server.js
```

服务启动后：
- 前端页面：<http://localhost:3000/wol.html>
- API 接口：`POST http://localhost:3000/api/wol`

### 2. 使用页面

1. 打开 <http://localhost:3000/wol.html>
2. 填写设备名称、MAC 地址（必填）、广播 IP/端口（选填）
3. 点击「保存设备」存入本地列表
4. 点击「发送唤醒包」唤醒目标设备

## API 规范

### POST `/api/wol`

**请求体：**
```json
{
  "mac": "AA:BB:CC:DD:EE:FF",   // 必填，MAC 地址
  "ip": "192.168.1.255",        // 可选，目标广播 IP，默认 255.255.255.255
  "port": 9                     // 可选，目标端口，默认 9
}
```

**响应：**
```json
// 成功
{ "success": true, "message": "Magic packet sent", "broadcastIp": "...", "port": 9, "bytes": 102 }

// 失败
{ "success": false, "message": "错误信息" }
```

## 部署建议

| 场景 | 建议 |
|------|------|
| 局域网内部使用 | 直接在任意一台常开机器（树莓派、NAS、服务器）运行 Node 服务 |
| 跨网段/远程唤醒 | 在路由器配置端口转发（UDP 9/7 → 目标广播 IP），或使用 Tailscale/ZeroTier 组网后填入对端 IP |
| 生产环境 | 加上简单的 Token 鉴权、HTTPS、Docker 容器化部署 |

## 前置条件（目标设备）

1. **BIOS/UEFI** 开启 `Wake on LAN` / `Power On by PCIe`
2. **网卡驱动** 开启 `Wake on Magic Packet` / `Wake on Pattern Match`
3. **有线连接** 网线插好（WiFi 通常不支持 WOL）
4. 系统关机/休眠时网卡仍供电（Windows 关闭「快速启动」可能有帮助）

## 自定义后端

只需实现一个 HTTP 接口接收 POST 请求，发送 102 字节魔术包：
- 前 6 字节：`FF FF FF FF FF FF`
- 后 96 字节：目标 MAC 地址重复 16 次
- UDP 广播发送到指定 IP:端口

支持任意语言：Python、Go、Rust、PHP 等。

## 许可证

MIT License
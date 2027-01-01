# 木韵五子棋 · 微信好友联机 H5

专为微信内置浏览器优化的实时联机五子棋，**零第三方依赖**（纯 Node.js 原生 HTTP + RFC 6455 WebSocket），开箱即跑，无需注册小程序账号。

## 核心功能

- **标准 15×15 五子棋盘**：225 个交叉点、标准五星位、`A–O` / `1–15` 坐标；桌面端自动双栏大棋盘，手机端铺满屏幕宽度。
- **一键建房 & 微信直达邀请**：生成 6 位数字房间号，支持复制微信邀请文案，也支持直接点击微信右上角 `···` 转发当前页面，好友点开即自动识别房间加入。
- **手机端防误触落子**：手机触屏默认开启「防误触」模式，点击交叉点先显示十字准星与落子预览，确认无误后再落子（支持随时切换单点落子）。
- **完整好友对局体验**：
  - **悔棋**：向对方发起悔棋请求，同意后自动判断撤回 1 步（刚落完子）或 2 步（对方已应手）。
  - **认输**：带二次确认，防止误触。
  - **再来一局**：双方确认后开新局，**自动互换黑白先后手**，并累计双方胜场。
  - **微信切后台断线重连**：内置 `wss://` 自动适配与 20~25 秒双端心跳保活，切出去回微信消息再回来自动恢复当前棋局。
  - **辅助体验**：最后落子高亮、五连珠金线高亮、棋步「手数」显示开关、木质落子音效开关。

---

## 本地运行与测试

环境要求：Node.js 18 及以上（无需执行 `npm install`）。

```bash
# 启动服务（默认监听 3000 端口）
npm start

# 运行规则与联机自动化测试
npm test
```

---

## 推送到 GitHub 并上线（适合中国大陆微信好友联机）

### 第一步：推送代码到你的 GitHub 仓库

1. 在 GitHub 上新建一个空仓库（例如命名为 `wechat-gomoku`，Public / Private 均可）。
2. 在本项目目录执行：
   ```bash
   cd /Users/youchen/.gemini/antigravity/scratch/wechat-gomoku
   git init -b main
   git add .
   git commit -m "feat: 微信好友联机五子棋 H5"
   git remote add origin https://github.com/<你的GitHub用户名>/wechat-gomoku.git
   git push -u origin main
   ```

### 第二步：对接国内可直连的云平台一键部署

#### 推荐 A：Sealos 国内版（纯大陆机房，三网直连快、关停不扣费）
1. 登录 [Sealos 国内版](https://cloud.sealos.run/)（支持微信/手机号/GitHub 登录，新用户通常送体验金，按秒计费，不用时暂停不花钱）。
2. 打开「应用管理」→「部署应用」→ 选择从 GitHub 仓库 / Dockerfile 部署（本项目根目录已内置 [Dockerfile](./Dockerfile)）。
3. 仓库选 `wechat-gomoku`，分支 `main`，容器端口填 `3000`，勾选「开启外网访问（HTTPS）」。
4. 几十秒部署完成后，把生成的 `https://...` 链接发给微信好友即可联机！

#### 推荐 B：Zeabur（GitHub 一键导入，支持中国大陆/香港节点）
1. 登录 [Zeabur](https://zeabur.com/)，新建项目，选择 **Deploy from GitHub** 并授权你的 `wechat-gomoku` 仓库。
2. 节点选**中国大陆（可用预备案子域名）**或**中国香港 / 东京**，Zeabur 会自动识别 `Dockerfile` / `package.json` 并注入 `PORT` 环境变量。
3. 绑定平台域名后即可得到 `https://...` 地址（注：常驻 WebSocket 后端需使用 Developer 计划或按量付费额度）。

#### 临时零费用方案：本机 `npm start` + 国内内网穿透（cpolar / SakuraFrp）
如果只想今天马上试玩几盘：
1. 保持本机 `npm start` 在 `3000` 端口运行。
2. 使用 [cpolar](https://www.cpolar.com/) 运行 `cpolar http 3000`，将生成的 `https://...` 链接发给好友（如微信提示复制浏览，让好友在手机自带浏览器打开即可）。

#### 自有国内服务器（阿里云 / 腾讯云）
```bash
docker build -t wechat-gomoku .
docker run -d -p 3000:3000 --restart unless-stopped --name gomoku wechat-gomoku
```
Nginx 反向代理示例（确保 `/ws` 支持 WebSocket）：
```nginx
location /ws {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 3600s;
}
```

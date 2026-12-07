# 问题卡（自托管版）

问题卡与判断表的网页工具，可以部署在自己的服务器上。界面和交互与 Claude 里的版本完全一样，区别只在背后：

| | Claude 里的版本 | 自托管版 |
|---|---|---|
| AI 还原 | Claude 内置 | 服务器调用火山引擎方舟 Coding Plan（默认 `deepseek-v4.1-flash`），Key 只在服务器的 `.env` 里，不会发到浏览器 |
| 数据 | Claude 云端存储 | 服务器上的 `data/cards.json` 一个文件 |
| 登录 | Claude 账号 | 浏览器弹框输入账号密码（`APP_USER` / `APP_PASSWORD`） |

## 默认方案（以及为什么这么选）

- **单人使用，多设备同步**：数据存在服务器上，电脑、手机打开同一个地址看到的是同一份数据，页面每 5 秒自动同步一次。不做多账号。
- **存储用 JSON 文件**：卡片数量是几十到几百张，一个文件足够，备份就是复制这个文件，不需要装数据库。
- **服务器系统**：按 Linux（Ubuntu / Debian / CentOS 都可以）写。推荐 Docker 部署，不用 Docker 也可以直接用 Node.js 跑。
- **AI 服务**：默认火山引擎方舟 Coding Plan，走它兼容 Anthropic 的接口 `https://ark.cn-beijing.volces.com/api/coding`，模型 `deepseek-v4.1-flash`。国内服务器可以直连。也可以换成方舟上的其他模型，或者改回 Anthropic 官方，见「配置项」。

## 目录结构

```
problem-cards/
├── public/
│   ├── index.html        # 页面（与 Claude 里的版本相同，只多引用了一个适配脚本）
│   └── claude-shim.js    # 适配层：把页面里的 AI / 存储调用转到本服务器的 /api
├── server.js             # 后端：静态文件、数据读写、AI 代理、登录
├── scripts/test-ai.mjs   # 检查 AI 服务能否调通：npm run test-ai
├── data/                 # 数据目录（cards.json 会自动生成）
├── .env.example          # 配置模板
├── Dockerfile
├── docker-compose.yml
└── deploy/
    ├── nginx.conf              # Nginx 反向代理示例
    └── problem-cards.service   # 不用 Docker 时的 systemd 示例
```

## 先在本地跑起来

需要 Node.js 22.9 或更新版本。

```bash
cd problem-cards
cp .env.example .env      # 填 AI_API_KEY，本地可以先不设密码
npm install
npm run test-ai           # 先确认 AI 能调通
npm start
```

打开 http://localhost:3000 。

`AI_API_KEY` 是火山引擎方舟控制台里 Coding Plan 的 API Key。不填也能用，只是「AI 还原」按钮不会出现。

## 部署到云服务器

### 方式一：Docker（推荐）

服务器上装好 Docker 和 Docker Compose，然后：

```bash
# 1. 从 GitHub 拉代码到服务器（仓库是私有的，见下面「用 GitHub 管理和更新」）
cd /opt
git clone https://github.com/pxjgithub/problem-cards.git
cd problem-cards

# 2. 配置
cp .env.example .env
vi .env                   # 填 AI_API_KEY，一定要设置 APP_PASSWORD

# 3. 启动
docker compose up -d --build

# 查看日志
docker compose logs -f

# 检查 AI 能否调通
docker compose exec problem-cards node scripts/test-ai.mjs
```

默认只监听服务器本机的 3000 端口（`127.0.0.1:3000`），由 Nginx 对外，见下面「配域名和 HTTPS」。
如果只想先用 IP 访问试试，把 `docker-compose.yml` 里的 `"127.0.0.1:3000:3000"` 改成 `"3000:3000"`，再在云服务器的安全组里放行 3000 端口，然后访问 `http://服务器IP:3000`。

更新版本见下面「用 GitHub 管理和更新」。`data/` 目录和 `.env` 不在仓库里，更新不会覆盖它们。

### 方式二：直接用 Node.js

```bash
# 服务器上装 Node.js 22（Ubuntu 示例）
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs

cd /opt && git clone https://github.com/pxjgithub/problem-cards.git && cd problem-cards
cp .env.example .env && vi .env
npm ci --omit=dev
npm run test-ai           # 确认 AI 能调通
npm start                 # 先前台跑一下确认没问题
```

要让它常驻、开机自启，用 `deploy/problem-cards.service`：

```bash
sudo cp deploy/problem-cards.service /etc/systemd/system/
sudo chown -R www-data /opt/problem-cards/data
sudo systemctl daemon-reload
sudo systemctl enable --now problem-cards
sudo systemctl status problem-cards
```

## 用 GitHub 管理和更新

代码在私有仓库 https://github.com/pxjgithub/problem-cards 。`.env`（含 Key）和 `data/`（你的卡片）都在 `.gitignore` 里，不会被提交。

**服务器第一次拉取私有仓库**，任选一种：

- 用 GitHub 的 Personal Access Token：在 GitHub「Settings → Developer settings → Fine-grained tokens」建一个只对 problem-cards 有 Contents 读权限的 token，`git clone` 时用户名填 `pxjgithub`、密码填这个 token。可以执行 `git config --global credential.helper store` 让服务器记住。
- 或者用 Deploy Key：在服务器 `ssh-keygen -t ed25519`，把 `~/.ssh/id_ed25519.pub` 加到仓库「Settings → Deploy keys」，然后 `git clone git@github.com:pxjgithub/problem-cards.git`。

**之后每次更新**：

```bash
cd /opt/problem-cards
git pull
docker compose up -d --build      # Docker 部署
# 或者：npm ci --omit=dev && sudo systemctl restart problem-cards   # Node 直接部署
```

只改了 `public/index.html` 的更新，`git pull` 后刷新页面就生效（Docker 部署仍需 `up -d --build`，因为页面打包在镜像里）。

**自己改代码**：在电脑上 `git clone` 下来，改完 `git add . && git commit -m "说明" && git push`，再到服务器 `git pull`。

### 配域名和 HTTPS（Nginx）

```bash
sudo apt-get install -y nginx
sudo cp deploy/nginx.conf /etc/nginx/conf.d/problem-cards.conf
sudo vi /etc/nginx/conf.d/problem-cards.conf   # 把 cards.example.com 换成你的域名
sudo nginx -t && sudo systemctl reload nginx

# 免费 HTTPS 证书
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d 你的域名
```

域名要先解析到服务器 IP。国内服务器用域名访问需要先做 ICP 备案。

**一定要上 HTTPS**：登录用的是浏览器自带的账号密码框，走 HTTP 时密码是明文传输的。

## 配置项

| 变量 | 说明 | 默认 |
|---|---|---|
| `AI_BASE_URL` | AI 服务地址（兼容 Anthropic 接口）。留空表示用 Anthropic 官方 | `https://ark.cn-beijing.volces.com/api/coding` |
| `AI_API_KEY` | AI 服务的 Key，不填则没有 AI 还原 | 空 |
| `AI_MODEL` | 模型名，可换成方舟 Coding Plan 支持的其他模型 | `deepseek-v4.1-flash` |
| `AI_EFFORT` | 思考力度，仅 Anthropic 官方有效 | `medium` |
| `APP_USER` | 登录账号 | `admin` |
| `APP_PASSWORD` | 登录密码，不填则不需要登录（只建议本地用） | 空 |
| `PORT` | 监听端口 | `3000` |
| `DATA_DIR` | 数据目录 | `./data`（Docker 里是 `/app/data`） |

## 数据和备份

- 所有卡片都在 `data/cards.json`。备份就是复制这个文件，恢复就是放回去再重启。
- 可以加一个每天的定时备份，例如 `crontab -e` 里加：
  `0 3 * * * cp /opt/problem-cards/data/cards.json /opt/backup/cards-$(date +\%F).json`
- 第一次打开时会自动放入 3 张「示例」卡，看完可以删掉。
- 浏览器里也会缓存一份，服务器暂时连不上时改动先存在本地，页面左下角会提示。

## 常见问题

**「AI 还原」按钮不见了**：服务器没有读到 `AI_API_KEY`。检查 `.env`，改完要重启（Docker：`docker compose up -d`）。

**点 AI 还原后提示没成功**：先跑 `npm run test-ai`（Docker 里是 `docker compose exec problem-cards node scripts/test-ai.mjs`）看具体报错。常见原因：Key 填错或过期、Coding Plan 额度用完、模型名写错。如果改用 Anthropic 官方，国内服务器通常直连不了，需要海外服务器或者配置出口代理：在 `.env` 里加 `HTTPS_PROXY=http://代理地址:端口` 和 `NODE_USE_ENV_PROXY=1`（需要 Node.js 22.21 或更新版本，Docker 镜像已满足）。

**AI 填写不是逐字出现，而是最后一下子出来**：Nginx 缓冲没关，确认配置里有 `proxy_buffering off;`。

**字体和 Claude 里看到的不一样**：页面从 Google Fonts 加载 Inter 和思源黑体，国内网络可能加载不到，会自动退回系统字体（苹方 / 微软雅黑），不影响使用。

**手机上怎么用**：浏览器打开你的域名即可，界面会自动切到手机布局。可以用浏览器的「添加到主屏幕」当 App 用。

## 安全提醒

- 公网部署必须设置 `APP_PASSWORD` 并开启 HTTPS。
- `.env` 里有 API Key，不要提交到代码仓库，也不要发给别人。如果 Key 曾经在聊天、截图里出现过，建议到方舟控制台重新生成一个。

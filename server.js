// 问题卡 自托管后端：静态页面 + 数据存取 + AI 代理（API Key 只在服务器端）
import express from 'express';
import Anthropic from '@anthropic-ai/sdk';
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';

const dir = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = process.env.DATA_DIR || path.join(dir, 'data');
const STORE = path.join(DATA_DIR, 'cards.json');
// AI 服务：任何兼容 Anthropic Messages 接口的服务都可以。
// 默认是火山引擎方舟 Coding Plan；把 AI_BASE_URL 留空则直连 Anthropic 官方。
const AI_BASE_URL = (process.env.AI_BASE_URL ?? 'https://ark.cn-beijing.volces.com/api/coding').trim();
const AI_API_KEY = (process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || '').trim();
const OFFICIAL = !AI_BASE_URL;
const MODEL = process.env.AI_MODEL || (OFFICIAL ? 'claude-opus-5-5' : 'deepseek-v4.1-flash');
const EFFORT = process.env.AI_EFFORT || 'medium'; // 只对 Anthropic 官方生效
const USER = process.env.APP_USER || 'admin';
const PASS = process.env.APP_PASSWORD || '';
const hasAI = !!AI_API_KEY;
const anthropic = !hasAI ? null
  : OFFICIAL ? new Anthropic({ apiKey: AI_API_KEY })
  // 第三方兼容服务一般用 Bearer 鉴权，同时带上 x-api-key 以兼容两种写法
  : new Anthropic({ baseURL: AI_BASE_URL, authToken: AI_API_KEY, defaultHeaders: { 'x-api-key': AI_API_KEY } });

/* ---------- 数据：一个 JSON 文件，写入排队 + 原子替换 ---------- */
await mkdir(DATA_DIR, { recursive: true });
let docs = {};
if (existsSync(STORE)) docs = JSON.parse(await readFile(STORE, 'utf8') || '{}');
let writing = Promise.resolve();
function save() {
  writing = writing.then(async () => {
    const tmp = STORE + '.tmp';
    await writeFile(tmp, JSON.stringify(docs));
    await rename(tmp, STORE);
  }).catch((e) => console.error('保存失败', e));
  return writing;
}

const app = express();
app.disable('x-powered-by');

/* ---------- 访问密码（设置了 APP_PASSWORD 才启用） ---------- */
if (PASS) {
  app.use((req, res, next) => {
    const [type, val] = (req.headers.authorization || '').split(' ');
    if (type === 'Basic' && val) {
      const [u, ...rest] = Buffer.from(val, 'base64').toString().split(':');
      const p = rest.join(':');
      const eq = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
      if (eq(u, USER) && eq(p, PASS)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="problem-cards", charset="UTF-8"').status(401).send('需要登录');
  });
} else {
  console.warn('提醒：没有设置 APP_PASSWORD，任何能访问这个地址的人都能看到和修改数据。');
}

app.use(express.json({ limit: '2mb' }));
app.use(express.static(path.join(dir, 'public'), { extensions: ['html'] }));

app.get('/api/health', (_req, res) => res.json({ ok: true }));
app.get('/api/config', (_req, res) => res.json({ ai: hasAI }));

app.get('/api/docs', (_req, res) => res.json(docs));
app.get('/api/docs/:id', (req, res) => {
  const d = docs[req.params.id];
  d ? res.json(d) : res.status(404).end();
});
app.put('/api/docs/:id', async (req, res) => {
  if (!req.body || typeof req.body !== 'object') return res.status(400).end();
  docs[req.params.id] = req.body;
  await save();
  res.status(204).end();
});
app.delete('/api/docs/:id', async (req, res) => {
  delete docs[req.params.id];
  await save();
  res.status(204).end();
});

/* ---------- AI 还原：把模型输出的文本流式转发给浏览器 ---------- */
app.post('/api/ai', async (req, res) => {
  if (!anthropic) return res.status(503).json({ error: 'AI 未配置' });
  const prompt = String((req.body && req.body.prompt) || '');
  if (!prompt.trim() || prompt.length > 30000) return res.status(400).json({ error: '内容为空或太长' });

  res.set({ 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
  res.flushHeaders();

  const messages = [{ role: 'user', content: prompt }];
  const stream = OFFICIAL
    // Anthropic 官方：指定思考力度，被安全策略拦截时自动换模型重试
    ? anthropic.beta.messages.stream({ model: MODEL, max_tokens: 16000, output_config: { effort: EFFORT },
        betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default', messages })
    : anthropic.messages.stream({ model: MODEL, max_tokens: 16000, messages });
  res.on('close', () => { if (!res.writableEnded) stream.abort(); });
  stream.on('text', (t) => res.write(t));

  try {
    const msg = await stream.finalMessage();
    if (msg.stop_reason === 'refusal') res.write('\u0000ERR:refusal');
    else if (msg.stop_reason === 'max_tokens') res.write('\u0000ERR:max_tokens');
  } catch (e) {
    if (!res.writableEnded && !res.destroyed) {
      const code = e instanceof Anthropic.RateLimitError ? 'rate_limited'
        : e instanceof Anthropic.AuthenticationError ? 'auth'
        : e instanceof Anthropic.APIUserAbortError ? 'aborted'
        : e instanceof Anthropic.APIError ? 'api_' + (e.status || 'error')
        : 'error';
      if (code !== 'aborted') console.error('AI 调用失败', e.message);
      res.write('\u0000ERR:' + code);
    }
  }
  res.end();
});

app.listen(PORT, () => console.log(`问题卡已启动：http://localhost:${PORT}  ·  AI ${hasAI ? '已开启（' + MODEL + ' @ ' + (AI_BASE_URL || 'Anthropic 官方') + '）' : '未配置'}`));

// 检查 AI 服务能不能通：npm run test-ai
import Anthropic from '@anthropic-ai/sdk';
const base = (process.env.AI_BASE_URL ?? 'https://ark.cn-beijing.volces.com/api/coding').trim();
const key = (process.env.AI_API_KEY || process.env.ANTHROPIC_API_KEY || '').trim();
const model = process.env.AI_MODEL || (base ? 'deepseek-v4.1-flash' : 'claude-opus-5-5');
if (!key) { console.error('没有读到 AI_API_KEY，请检查 .env'); process.exit(1); }
const client = base ? new Anthropic({ baseURL: base, authToken: key, defaultHeaders: { 'x-api-key': key } }) : new Anthropic({ apiKey: key });
console.log(`正在调用 ${model} @ ${base || 'Anthropic 官方'} …`);
try {
  const msg = await client.messages.create({ model, max_tokens: 64, messages: [{ role: 'user', content: '只回复：连接成功' }] });
  console.log('返回：', msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('').trim());
  console.log('✓ AI 服务可用');
} catch (e) {
  console.error('✗ 调用失败：', e.status || '', e.message);
  process.exit(1);
}

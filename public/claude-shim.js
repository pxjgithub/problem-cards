/* 自托管适配层：在浏览器里提供页面原本依赖的 window.claude（sample / db / user），
   请求都发到同源的后端 /api/*。页面代码本身不用改。 */
(() => {
  const json = { 'content-type': 'application/json' };
  const fail = (r) => {
    const code = r.status === 429 ? 'rate_limited' : r.status === 503 ? 'not_granted' : 'http_' + r.status;
    return Object.assign(new Error('请求失败 ' + r.status), { code });
  };

  /* AI：流式拿回文本，每来一段就把累计文本交给 onText */
  async function sample(prompt, opts = {}) {
    const r = await fetch('/api/ai', { method: 'POST', headers: json, body: JSON.stringify({ prompt }), signal: opts.signal });
    if (!r.ok) throw fail(r);
    const rd = r.body.getReader(), dec = new TextDecoder();
    let text = '';
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      text += dec.decode(value, { stream: true });
      const i = text.indexOf('\u0000ERR:');
      if (i >= 0) { const code = text.slice(i + 5).trim(); throw Object.assign(new Error('AI 出错：' + code), { code }); }
      opts.onText && opts.onText({ text });
    }
    return { text };
  }

  /* 存储：一个集合，按 id 存每张卡；onSnapshot 用轮询模拟，多台设备打开也能同步 */
  let pending = 0, last = '';
  const listeners = [];
  async function pull(force) {
    const r = await fetch('/api/docs', { cache: 'no-store' });
    if (!r.ok) throw fail(r);
    const all = await r.json(), s = JSON.stringify(all);
    if (!force && s === last) return;
    last = s;
    const snap = {
      metadata: { fromCache: false, hasPendingWrites: pending > 0 },
      docs: Object.keys(all).map((id) => ({ id, data: () => JSON.parse(JSON.stringify(all[id])) })),
    };
    for (const l of listeners) l.ok(snap);
  }
  const url = (id) => '/api/docs/' + encodeURIComponent(id);
  const collection = () => ({
    doc: (id) => ({
      async set(body) {
        pending++;
        try { const r = await fetch(url(id), { method: 'PUT', headers: json, body: JSON.stringify(body) }); if (!r.ok) throw fail(r); }
        finally { pending--; }
      },
      async delete() {
        pending++;
        try { const r = await fetch(url(id), { method: 'DELETE' }); if (!r.ok && r.status !== 404) throw fail(r); }
        finally { pending--; }
      },
      async get() {
        const r = await fetch(url(id), { cache: 'no-store' });
        if (r.status === 404) return { exists: false, data: () => undefined };
        if (!r.ok) throw fail(r);
        const d = await r.json();
        return { exists: true, data: () => d };
      },
    }),
    onSnapshot(ok, err) {
      listeners.push({ ok, err });
      pull(true).catch((e) => err && err(e));
      setInterval(() => { if (!document.hidden) pull().catch(() => {}); }, 5000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden) pull().catch(() => {}); });
      return () => {};
    },
  });

  let cfg = null;
  const config = () => cfg || (cfg = fetch('/api/config', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));

  window.claude = {
    async use(name) {
      if (name === 'sample') { const c = await config(); if (!c.ai) throw Object.assign(new Error('AI 未配置'), { code: 'not_granted' }); return sample; }
      if (name === 'db') return { collection };
      if (name === 'user') return { id: async () => 'me' };
      throw new Error('未知能力 ' + name);
    },
  };
})();

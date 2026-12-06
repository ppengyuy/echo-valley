import http from 'node:http';
import { createReadStream, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const DIST = join(ROOT, 'dist');
const PORT = Number(process.env.PORT || 3000);
const UPSTREAM = 'https://developer.zhihu.com/v1/chat/completions';
const ZHIDA_PATH = '/api/zhida/v1/chat/completions';
const ZHIHU_OAUTH_PATH = '/api/zhihu-oauth/access_token';
const ZHIHU_OPEN_PREFIX = '/api/zhihu-open';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function sendText(res, status, text, extraHeaders = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  for (const [name, value] of Object.entries(extraHeaders)) res.setHeader(name, value);
  res.end(text);
}

/** 区间不合法时统一回 416，并告诉对方文件多大。 */
function sendRangeNotSatisfiable(res, size) {
  res.statusCode = 416;
  res.setHeader('Content-Range', `bytes */${size}`);
  res.setHeader('Content-Length', '0');
  res.end();
}

/**
 * 静态文件：流式读、ETag/304、严格 Range、HEAD 无 body。
 * 大文件（十几 MB 的 wav）不能整块读进内存，否则并发几个就会把进程顶住。
 */
function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendText(res, 405, 'method not allowed', { Allow: 'GET, HEAD' });
  }

  let decoded = pathname;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, 'bad path');
  }
  if (decoded.includes('\0')) return sendText(res, 400, 'bad path');

  const target = resolve(join(DIST, normalize(decoded)));
  if (target !== DIST && !target.startsWith(DIST + sep)) {
    return sendText(res, 403, 'forbidden');
  }

  let file = target;
  let stat;
  try {
    stat = statSync(file);
    if (stat.isDirectory()) {
      const indexFile = join(file, 'index.html');
      const indexStat = statSync(indexFile);
      if (!indexStat.isFile()) throw new Error('not a file');
      file = indexFile;
      stat = indexStat;
    } else if (!stat.isFile()) {
      throw new Error('not a file');
    }
  } catch {
    // 带扩展名却没找到：是真 404，别拿 index.html 冒充 JS/CSS。
    if (extname(decoded)) return sendText(res, 404, 'not found');
    // 无扩展名：交给前端路由。
    file = join(DIST, 'index.html');
    try {
      stat = statSync(file);
    } catch {
      return sendText(res, 503, 'dist 不存在，请先 npm run build');
    }
    if (!stat.isFile()) return sendText(res, 503, 'dist 不存在，请先 npm run build');
  }

  const contentType = MIME[extname(file).toLowerCase()] || 'application/octet-stream';
  const etag = `W/"${stat.size.toString(16)}-${Math.floor(stat.mtimeMs).toString(16)}"`;

  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', file.includes(`${sep}assets${sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('ETag', etag);
  res.setHeader('Last-Modified', stat.mtime.toUTCString());
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const ifNoneMatch = req.headers['if-none-match'];
  if (
    typeof ifNoneMatch === 'string' &&
    (ifNoneMatch.trim() === '*' || ifNoneMatch.split(',').some((tag) => tag.trim() === etag))
  ) {
    res.statusCode = 304;
    res.end();
    return;
  }

  const size = stat.size;
  let range = null;
  const rangeHeader = req.headers.range;
  if (typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=') && !rangeHeader.includes(',')) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
    if (match && (match[1] || match[2])) {
      let start;
      let end;
      if (!match[1]) {
        const suffix = Number(match[2]);
        if (!Number.isSafeInteger(suffix) || suffix <= 0 || size === 0) {
          return sendRangeNotSatisfiable(res, size);
        }
        start = Math.max(0, size - suffix);
        end = size - 1;
      } else {
        start = Number(match[1]);
        end = match[2] ? Number(match[2]) : size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || size === 0 || start >= size || end < start) {
          return sendRangeNotSatisfiable(res, size);
        }
        end = Math.min(end, size - 1);
      }
      range = { start, end };
    }
  }

  if (range) {
    res.statusCode = 206;
    res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
    res.setHeader('Content-Length', String(range.end - range.start + 1));
  } else {
    res.statusCode = 200;
    res.setHeader('Content-Length', String(size));
  }

  if (req.method === 'HEAD' || size === 0) {
    res.end();
    return;
  }

  const stream = createReadStream(file, range ? { start: range.start, end: range.end } : undefined);
  stream.on('error', () => {
    if (!res.headersSent) sendText(res, 500, 'read failed');
    else res.destroy();
  });
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}

async function proxyZhida(req, res) {
  const secret = process.env.ZHIDA_ACCESS_SECRET;
  if (!secret) {
    return sendJson(res, 503, { error: { message: 'missing ZHIDA_ACCESS_SECRET' } });
  }

  try {
    const chunks = [];
    let total = 0;
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buffer.length;
      // 这个接口只收一句对话，几十 KB 足够；不设上限等于让任何人用内存打满进程。
      if (total > 512 * 1024) {
        sendJson(res, 413, { error: { message: 'payload too large' } });
        req.destroy();
        return;
      }
      chunks.push(buffer);
    }

    const upstream = await fetch(UPSTREAM, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${secret}`,
        'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
      },
      body: Buffer.concat(chunks),
    });
    const text = await upstream.text();
    res.statusCode = upstream.status;
    const contentType = upstream.headers.get('content-type');
    if (contentType) res.setHeader('Content-Type', contentType);
    res.end(text);
    console.log(`[zhida] upstream ${upstream.status}`);
  } catch (error) {
    console.warn('[zhida] upstream failed', error instanceof Error ? error.message : error);
    sendJson(res, 502, { error: { message: 'zhida upstream failed' } });
  }
}

/**
 * 知乎 OAuth 授权码换 token。app_key 只在 Node 侧从环境变量读取，
 * 不进浏览器包、不写日志；回调地址必须与开放平台登记值一致。
 */
async function exchangeZhihuCode(req, res) {
  const appId = (process.env.ZHIHU_OAUTH_APP_ID || '').trim();
  const appKey = (process.env.ZHIHU_OAUTH_APP_KEY || '').trim();
  const redirectUri = (process.env.ZHIHU_OAUTH_REDIRECT_URI || '').trim();
  if (!appId || !appKey || !redirectUri) {
    return sendJson(res, 503, { error: { message: 'missing ZHIHU_OAUTH_* config' } });
  }
  try {
    const chunks = [];
    for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const { code } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    if (!code || typeof code !== 'string') return sendJson(res, 400, { error: { message: 'missing code' } });
    const form = new URLSearchParams({
      app_id: appId,
      app_key: appKey,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
      code,
    });
    const upstream = await fetch('https://openapi.zhihu.com/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: form.toString(),
    });
    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.end(text);
  } catch {
    sendJson(res, 502, { error: { message: 'zhihu oauth exchange failed' } });
  }
}

/** 开放平台用户接口代理：Bearer 用服务端密钥，用户 token 由浏览器透传。 */
async function proxyZhihuOpen(req, res, url) {
  const secret = (process.env.ZHIHU_ACCESS_SECRET || process.env.ZHIDA_ACCESS_SECRET || '').trim();
  if (!secret) return sendJson(res, 503, { error: { message: 'missing ZHIHU_ACCESS_SECRET' } });
  try {
    const path = url.pathname.slice(ZHIHU_OPEN_PREFIX.length) || '/';
    const headers = {
      Authorization: `Bearer ${secret}`,
      'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
      'Content-Type': 'application/json',
    };
    const oauthToken = req.headers['x-oauth-token'];
    if (typeof oauthToken === 'string' && oauthToken) headers['X-OAuth-Token'] = oauthToken;
    const upstream = await fetch(`https://developer.zhihu.com${path}${url.search}`, { headers });
    const text = await upstream.text();
    res.statusCode = upstream.status;
    res.setHeader('Content-Type', upstream.headers.get('content-type') || 'application/json');
    res.end(text);
  } catch {
    sendJson(res, 502, { error: { message: 'zhihu open upstream failed' } });
  }
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname;
  if (pathname === ZHIDA_PATH && req.method === 'POST') {
    void proxyZhida(req, res);
    return;
  }
  if (pathname === ZHIHU_OAUTH_PATH && req.method === 'POST') {
    void exchangeZhihuCode(req, res);
    return;
  }
  if (pathname.startsWith(ZHIHU_OPEN_PREFIX) && req.method === 'GET') {
    void proxyZhihuOpen(req, res, url);
    return;
  }
  if (pathname.startsWith('/api/')) {
    return sendJson(res, 404, { error: { message: 'not found' } });
  }
  serveStatic(req, res, pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[echo-valley] listening on 0.0.0.0:${PORT}`);
});

import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * 本地开发用的知乎直答转发。
 *
 * 浏览器只请求同源 /api/zhida/v1/chat/completions；
 * 这里在 Node 侧补 Authorization / X-Request-Timestamp，
 * Access Secret 不会出现在浏览器 bundle 里。
 */
function zhidaProxy(secret: string): Plugin {
  return {
    name: 'zhida-proxy',
    configureServer(server) {
      server.middlewares.use('/api/zhida', async (req, res) => {
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'method not allowed' } }));
          return;
        }

        if (!secret) {
          res.statusCode = 503;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'missing ZHIDA_ACCESS_SECRET' } }));
          return;
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          }

          const upstream = await fetch('https://developer.zhihu.com/v1/chat/completions', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${secret}`,
              'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
            },
            body: Buffer.concat(chunks).toString('utf8'),
          });

          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader(
            'Content-Type',
            upstream.headers.get('content-type') ?? 'application/json',
          );
          res.end(text);
          console.log(`[zhida] upstream ${upstream.status}`);
        } catch (error) {
          console.warn('[zhida] upstream failed', error);
          res.statusCode = 502;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ error: { message: 'zhida upstream failed' } }));
        }
      });
    },
  };
}

/**
 * 知乎开放平台（收藏 / 站内搜索 / 热榜）的开发代理。
 *
 * 浏览器只请求同源 /api/zhihu-open/...；这里在 Node 侧补 Access Secret 与时间戳。
 * 用户 OAuth token 由浏览器放在 X-OAuth-Token 里透传，不落 Node 侧存储。
 */
function zhihuOpenProxy(secret: string): Plugin {
  return {
    name: 'zhihu-open-proxy',
    configureServer(server) {
      server.middlewares.use('/api/zhihu-open', async (req, res) => {
        const respond = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };

        if (req.method !== 'GET') return respond(405, { error: { message: 'method not allowed' } });
        if (!secret) return respond(503, { error: { message: 'missing ZHIDA_ACCESS_SECRET' } });

        try {
          const path = (req.url ?? '/').replace(/^\/api\/zhihu-open/, '') || '/';
          const headers: Record<string, string> = {
            Authorization: `Bearer ${secret}`,
            'X-Request-Timestamp': String(Math.floor(Date.now() / 1000)),
            'Content-Type': 'application/json',
          };
          const oauthToken = req.headers['x-oauth-token'];
          if (typeof oauthToken === 'string' && oauthToken) headers['X-OAuth-Token'] = oauthToken;

          const upstream = await fetch(`https://developer.zhihu.com${path}`, { headers });
          const text = await upstream.text();
          res.statusCode = upstream.status;
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
          res.end(text);
        } catch (error) {
          console.warn('[zhihu-open] upstream failed', error);
          respond(502, { error: { message: 'zhihu open upstream failed' } });
        }
      });
    },
  };
}

/**
 * 知乎 OAuth 的授权码换 token。
 *
 * app_key 只在这里读，浏览器拿不到；本地预览地址无法完成真实登录，
 * 部署后用平台环境变量注入 app_key，并把回调地址登记成公网 HTTPS 地址。
 */
function zhihuOAuthProxy(appId: string, appKey: string, redirectUri: string): Plugin {
  return {
    name: 'zhihu-oauth-proxy',
    configureServer(server) {
      server.middlewares.use('/api/zhihu-oauth/access_token', async (req, res) => {
        const respond = (status: number, body: unknown) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(body));
        };

        if (req.method !== 'POST') return respond(405, { error: { message: 'method not allowed' } });
        if (!appId || !appKey || !redirectUri) {
          return respond(503, { error: { message: 'missing ZHIHU_OAUTH_* config' } });
        }

        try {
          const chunks: Buffer[] = [];
          for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
          const { code } = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as {
            code?: string;
          };
          if (!code) return respond(400, { error: { message: 'missing code' } });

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
          res.setHeader('Content-Type', upstream.headers.get('content-type') ?? 'application/json');
          res.end(text);
        } catch (error) {
          console.warn('[zhihu-oauth] exchange failed', error);
          respond(502, { error: { message: 'zhihu oauth exchange failed' } });
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  // 只在 Node 侧读取 Access Secret，不通过 VITE_* 暴露给浏览器。
  const env = loadEnv(mode, process.cwd(), '');
  const zhidaSecret = (env.ZHIDA_ACCESS_SECRET ?? '').trim();
  const oauthAppId = (env.ZHIHU_OAUTH_APP_ID ?? '').trim();
  const oauthAppKey = (env.ZHIHU_OAUTH_APP_KEY ?? '').trim();
  const oauthRedirect = (env.ZHIHU_OAUTH_REDIRECT_URI ?? '').trim();

  return {
    // 云函数 HTTP 服务挂在 /echo-valley 路径下，静态资源与接口都要带这个前缀。
    // 少了它，打包出的 HTML 会引用根目录 /assets/...，浏览器 404 白屏。
    base: '/echo-valley/',
    plugins: [
      react(),
      zhidaProxy(zhidaSecret),
      zhihuOpenProxy(zhidaSecret),
      zhihuOAuthProxy(oauthAppId, oauthAppKey, oauthRedirect),
    ],
    server: {
      port: 5178,
      host: '127.0.0.1',
      watch: {
        // 根目录里的预览图有时被看图软件锁住，会让文件监听直接崩掉。
        ignored: ['**/*.png', '**/*.jpg', '**/*.jpeg', '**/*.webp'],
      },
    },
    build: {
      chunkSizeWarningLimit: 1600,
    },
  };
});

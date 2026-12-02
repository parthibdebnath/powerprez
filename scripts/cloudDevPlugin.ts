// Development only: serves /api/cloud from `npm run dev` with a folder (.cloud-dev/) standing in
// for Vercel Blob, so cloud saving can be built and tested without touching the real store.
import type { Plugin } from 'vite';
import { createHash, webcrypto } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { join, dirname, relative } from 'node:path';

export function cloudDevPlugin(opts: { dir: string; publishPassword: string; delayMs?: number }): Plugin {
  const g = globalThis as { crypto?: unknown };
  if (!g.crypto) g.crypto = webcrypto;
  const root = opts.dir;
  const fileUrl = (p: string) => `/__cloud/${p}`;
  const etagOf = (b: Buffer) => '"' + createHash('sha1').update(b).digest('hex') + '"';
  return {
    name: 'powerprez-cloud-dev',
    async configureServer(server) {
      const { handleCloud, StoreConflict } = await server.ssrLoadModule('/api/_cloud.ts') as typeof import('../api/_cloud');
      type Store = import('../api/_cloud').CloudStore;
      const stat = async (p: string) => {
        try {
          const full = join(root, p);
          const [st, buf] = await Promise.all([fs.stat(full), fs.readFile(full)]);
          return { path: p, url: fileUrl(p), uploadedAt: Math.round(st.mtimeMs), size: st.size, etag: etagOf(buf) };
        } catch { return null; }
      };
      const walk = async (dir: string): Promise<string[]> => {
        const out: string[] = [];
        let ents: import('node:fs').Dirent[] = [];
        try { ents = await fs.readdir(dir, { withFileTypes: true }); } catch { return out; }
        for (const e of ents) {
          const f = join(dir, e.name);
          if (e.isDirectory()) out.push(...await walk(f)); else out.push(f);
        }
        return out;
      };
      const store: Store = {
        head: stat,
        async readText(p) { try { return await fs.readFile(join(root, p), 'utf8'); } catch { return null; } },
        async put(p, body, o) {
          const cur = await stat(p);
          if (o.overwrite === false && cur) throw new StoreConflict();
          if (o.ifMatch && (!cur || cur.etag !== o.ifMatch)) throw new StoreConflict();
          const full = join(root, p);
          await fs.mkdir(dirname(full), { recursive: true });
          await fs.writeFile(full, typeof body === 'string' ? body : Buffer.from(body));
          return (await stat(p))!;
        },
        async list(prefix) {
          const files = await walk(root);
          const rels = files.map((f) => relative(root, f).split('\\').join('/')).filter((r) => r.startsWith(prefix));
          return (await Promise.all(rels.map(stat))).filter(Boolean) as Awaited<ReturnType<Store['list']>>;
        },
        async del(urls) {
          for (const u of urls) await fs.rm(join(root, u.replace(/^\/__cloud\//, '')), { force: true });
        },
      };
      server.middlewares.use(async (req, res, next) => {
        const url = req.url || '';
        if (url.startsWith('/__cloud/')) {
          const p = decodeURIComponent(url.slice(9).split('?')[0]);
          if (p.includes('..')) { res.statusCode = 400; res.end(); return; }
          try {
            const buf = await fs.readFile(join(root, p));
            res.setHeader('content-type', 'application/octet-stream');
            res.setHeader('access-control-allow-origin', '*');
            res.end(buf);
          } catch { res.statusCode = 404; res.end(); }
          return;
        }
        if (!url.startsWith('/api/cloud')) return next();
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        const body = Buffer.concat(chunks);
        const headers = new Headers();
        for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v);
        const request = new Request(`http://${req.headers.host}${url}`, { method: req.method, headers, body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body });
        if (opts.delayMs) await new Promise((r) => setTimeout(r, opts.delayMs));
        const r = await handleCloud(request, { store, publishPassword: opts.publishPassword, cors: {} });
        if (process.env.DEV_CLOUD_LOG) console.log('[cloud]', req.method, url.replace(/lib=[0-9a-f]+&?/, ''), r.status);
        res.statusCode = r.status;
        r.headers.forEach((v, k) => res.setHeader(k, v));
        res.end(Buffer.from(await r.arrayBuffer()));
      });
    },
  };
}

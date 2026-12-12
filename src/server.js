// Static server for the served folder (the project folder, see locate() in render.js), plus private endpoints the in-page runtime uses to hand encoded bytes to Node.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { pipeline } from 'node:stream';
import { createRequire } from 'node:module';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.gif': 'image/gif', '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff': 'font/woff', '.woff2': 'font/woff2',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.wasm': 'application/wasm', '.txt': 'text/plain',
};

function mediabunnyBundle() {   // the ESM browser bundle that ships inside the pinned npm package
  let dir = dirname(createRequire(import.meta.url).resolve('mediabunny'));
  while (!existsSync(join(dir, 'dist', 'bundles', 'mediabunny.min.mjs'))) { const up = dirname(dir); if (up === dir) throw new Error('mediabunny bundle not found'); dir = up; }
  return join(dir, 'dist', 'bundles', 'mediabunny.min.mjs');
}

// Files for scene pages at fixed paths, so a page loads them the same way from the renderer and from the viewer.
const pageFile = file => () => new URL(`./page/${file}`, import.meta.url);
const PAGE_LIBS = {
  '/__motlab/footage.js': pageFile('footage.js'), '/__motlab/motion.js': pageFile('motion.js'), '/__motlab/transitions.js': pageFile('transitions.js'),
  '/__motlab/cuts.js': pageFile('cuts.js'), '/__motlab/overlays.js': pageFile('overlays.js'), '/__motlab/camera.js': pageFile('camera.js'), '/__motlab/sprite.js': pageFile('sprite.js'), '/__motlab/comp.js': pageFile('comp.js'), '/__motlab/transition.html': pageFile('transition.html'), '/__motlab/mediabunny.mjs': mediabunnyBundle,
};
export const pageLib = pathname => PAGE_LIBS[pathname]?.();

// Sends a file, honouring a single Range request so footage can be read in pieces and MP4s can be seeked.
// pipeline, not pipe: the browser aborts many range requests while it seeks, and pipe would leave the file open.
const stream = (res, path, range) => pipeline(createReadStream(path, range), res, () => {});
// name: the file name its type is taken from, when the file on disk has another (a checkpoint's stored copy).
export function sendFile(req, res, path, name = path) {
  const size = statSync(path).size, type = TYPES[extname(String(name)).toLowerCase()] || 'application/octet-stream';
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  const head = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
  if (m && (m[1] || m[2])) {
    const start = m[1] ? +m[1] : Math.max(0, size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (start >= size || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); res.end(); return 416; }
    res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
    stream(res, path, { start, end });
    return 206;
  }
  res.writeHead(200, { ...head, 'Content-Length': size });
  stream(res, path);
  return 200;
}

const readBody = req => new Promise((ok, no) => {
  const parts = [];
  req.on('data', d => parts.push(d));
  req.on('end', () => ok(Buffer.concat(parts)));
  req.on('error', no);
  req.on('close', () => { if (!req.complete) no(new Error('request aborted')); });
});

export async function startServer({ root }) {
  const ROOT = resolve(root), prefix = `/__motlab/${randomBytes(8).toString('hex')}`;
  const sinks = new Map(); let nextSink = 0;
  // Project files this server was asked for, as paths under ROOT, each with its time of change when it was first asked
  // for, or null when there was no such file: what a part actually loaded at runtime (scripts, fonts, pictures,
  // footage, and files those load in turn). The motlab libs and the sink POSTs are not recorded, and neither is
  // anything fetched from a remote URL, which this server never serves.
  const asked = new Map();

  const server = createServer(async (req, res) => {
    try {
      const u = new URL(req.url, 'http://x');
      if (u.pathname.startsWith(prefix + '/')) {
        const route = u.pathname.slice(prefix.length + 1);
        if (req.method === 'GET' && route === 'mediabunny.mjs') return sendFile(req, res, mediabunnyBundle());
        if (req.method === 'GET' && route === 'blank.html') { res.writeHead(200, { 'Content-Type': 'text/html' }); return res.end('<!doctype html><meta charset="utf-8"><title>motlab</title>'); }
        const sink = sinks.get(u.searchParams.get('id'));
        if (req.method === 'POST' && sink && (route === 'write' || route === 'append')) {
          const body = await readBody(req);
          if (sink.stream) await (sink.tail = sink.tail.then(() => new Promise((ok, no) => {
            if (sink.stream.destroyed || sink.stream.writableEnded) return no(new Error('pipe sink closed'));
            if (sink.stream.write(body)) ok();
            else {
              const done = fn => { sink.stream.off('drain', onDrain); sink.stream.off('error', onErr); sink.stream.off('close', onClose); fn(); };
              const onDrain = () => done(ok);
              const onErr = e => done(() => no(e));
              const onClose = () => done(() => no(new Error('pipe sink closed')));
              sink.stream.once('drain', onDrain).once('error', onErr).once('close', onClose);
            }
          })));
          else if (route === 'write') await sink.fh.write(body, 0, body.length, Number(u.searchParams.get('pos')));
          else await (sink.tail = sink.tail.then(async () => { await sink.fh.write(body, 0, body.length, sink.size); sink.size += body.length; }));
          res.writeHead(204); return res.end();
        }
        res.writeHead(404); return res.end();
      }
      const lib = pageLib(u.pathname);
      if (lib) return sendFile(req, res, lib);
      const path = join(ROOT, decodeURIComponent(u.pathname)), inside = path.startsWith(ROOT + sep);
      const st = inside && existsSync(path) ? statSync(path) : null, name = relative(ROOT, path).split(sep).join('/');
      if (inside && !st?.isDirectory() && !asked.has(name)) asked.set(name, st?.mtimeMs ?? null);
      if (!st || st.isDirectory()) { res.writeHead(404); return res.end(); }
      sendFile(req, res, path);
    } catch (e) { res.writeHead(500); res.end(String(e && e.message)); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;

  return {
    origin, base: origin + prefix,
    // The project files asked for so far, as [path, time of change or null], sorted. A caller that serves one part per
    // server reads this back when the part is done; a file asked for many times (footage sought with Range requests)
    // counts once.
    asked: () => [...asked].sort(([a], [b]) => a < b ? -1 : 1),
    // A sink is a file the page may write to: positional writes (MP4 muxer) or appends (raw bitstream, stills).
    async createSink(path) {
      const id = String(++nextSink), sink = { fh: await open(path, 'w'), size: 0, tail: Promise.resolve() };
      sinks.set(id, sink);
      return { id, path, close: async () => { sinks.delete(id); await sink.tail.catch(() => {}); await sink.fh.close(); } };
    },
    // A pipe sink forwards appended chunks straight into a Node Writable (e.g. ffmpeg stdin for raw RGBA ProRes 4444).
    createPipeSink(stream) {
      const id = String(++nextSink), sink = { stream, tail: Promise.resolve() };
      sinks.set(id, sink);
      return { id, close: async () => { sinks.delete(id); await sink.tail.catch(() => {}); } };
    },
    close: () => new Promise(r => { server.closeAllConnections(); server.close(r); }),
  };
}

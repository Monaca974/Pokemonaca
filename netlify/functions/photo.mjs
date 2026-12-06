// Photos des produits scellés prises par l'utilisateur. GET public (pour les balises <img>), POST protégé.
import { getStore } from '@netlify/blobs';
import fs from 'node:fs';
import path from 'node:path';
import { checkAuth, json } from '../lib/common.mjs';

function photos() {
  if (process.env.PM_LOCAL_STORE) {
    const dir = path.join(process.env.PM_LOCAL_STORE, 'photos');
    fs.mkdirSync(dir, { recursive: true });
    const f = (k) => path.join(dir, encodeURIComponent(k));
    return {
      get: async (k) => { try { return fs.readFileSync(f(k)); } catch { return null; } },
      set: async (k, buf) => fs.writeFileSync(f(k), Buffer.from(buf)),
    };
  }
  const s = getStore({ name: 'pokemonaca-photos', consistency: 'strong' });
  return { get: (k) => s.get(k, { type: 'arrayBuffer' }), set: (k, buf) => s.set(k, buf) };
}

export default async (req) => {
  const id = new URL(req.url).searchParams.get('id');
  if (!id || id.length > 200) return json({ error: 'id manquant' }, 400);
  if (req.method === 'GET') {
    const buf = await photos().get(id);
    if (!buf) return new Response('Not found', { status: 404 });
    return new Response(buf, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  if (req.method === 'POST') {
    const denied = checkAuth(req);
    if (denied) return denied;
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > 3e6) return json({ error: 'Image trop lourde' }, 413);
    await photos().set(id, buf);
    return json({ ok: true });
  }
  return json({ error: 'Méthode non autorisée' }, 405);
};

export const config = { path: '/api/photo' };

// Supabase client + helpers shared by every page.
import { toast, errMsg } from './ui.js';
const SUPABASE_JS = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/+esm';   // pinned version
let _sb;
export async function client() {
  if (_sb) return _sb;
  const r = await fetch('/.netlify/functions/config', { cache: 'no-store' });
  if (!r.ok) throw new Error('The site is not configured yet. See the setup guide (Netlify environment variables).');
  const cfg = await r.json();
  const { createClient } = await import(SUPABASE_JS);
  _sb = createClient(cfg.url, cfg.anon, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'edukit-auth' } });
  return _sb;
}
// throws a readable error when a query fails
export const ok = (res) => { if (res.error) { const e = new Error(res.error.message); e.code = res.error.code; throw e; } return res.data; };
export async function all(q, page = 1000) {          // read every row of a big query (PostgREST returns at most ~1000 per request)
  let out = [], from = 0;
  for (;;) { const d = ok(await q.range(from, from + page - 1)); out = out.concat(d); if (d.length < page) break; from += page; }
  return out;
}
export const PAGE_NAMES = {};
export { toast, errMsg };
// private files (logo, photos) are shown through short-lived signed links
const _urlCache = {};
export async function fileUrl(sb, path) {
  if (!path) return '';
  const c = _urlCache[path]; if (c && c.exp > Date.now()) return c.url;
  const r = await sb.storage.from('school-files').createSignedUrl(path, 3600);
  if (r.error) return '';
  _urlCache[path] = { url: r.data.signedUrl, exp: Date.now() + 3300000 };
  return r.data.signedUrl;
}
export async function uploadImage(sb, schoolId, file, name) {
  if (!file) return null;
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw new Error('Choose a JPG, PNG or WebP picture.');
  if (file.size > 1048576) throw new Error('The picture must be smaller than 1 MB.');
  const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
  const path = schoolId + '/' + name + '-' + Date.now() + '.' + ext;
  const r = await sb.storage.from('school-files').upload(path, file, { contentType: file.type, upsert: false });
  if (r.error) throw r.error;
  return path;
}

// call one of our Netlify Functions as the signed-in user
export async function callFn(sb, name, body) {
  const { data: { session } } = await sb.auth.getSession();
  const r = await fetch('/.netlify/functions/' + name, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session ? session.access_token : '') }, body: JSON.stringify(body || {}) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Request failed (' + r.status + ')');
  return d;
}

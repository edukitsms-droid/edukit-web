// UI helpers. `html` escapes every interpolated value by default, so user data can never inject markup.
export class Safe { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Safe(String(s ?? ''));
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const part = (v) => (v instanceof Safe ? v.s : Array.isArray(v) ? v.map(part).join('') : esc(v));
export const html = (strings, ...vals) => new Safe(strings.reduce((a, s, i) => a + s + (i < vals.length ? part(vals[i]) : ''), ''));
export const mount = (el, safe) => { el.innerHTML = safe instanceof Safe ? safe.s : esc(safe); return el; };
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
// delegated event handler; registering the same event+selector again REPLACES the old one (so redraws never double-fire)
export const on = (root, ev, sel, fn) => {
  root.__h = root.__h || {}; const key = ev + '|' + sel;
  if (root.__h[key]) root.removeEventListener(ev, root.__h[key]);
  root.__h[key] = (e) => { const t = e.target.closest(sel); if (t && root.contains(t)) fn(e, t); };
  root.addEventListener(ev, root.__h[key]);
};

export const N = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
let CUR = 'NGN';
export const setCurrency = (c) => { CUR = c || 'NGN'; };
export const money = (n) => { const sym = { NGN: '₦', USD: '$', GBP: '£', GHS: 'GH₵', KES: 'KSh ' }[CUR] || CUR + ' '; return sym + N(n).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
export const fdate = (d) => { if (!d) return ''; const x = new Date(d.length === 10 ? d + 'T00:00:00' : d); return isNaN(x) ? '' : x.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }); };
export const ftime = (d) => (d ? new Date(d).toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');
export const today = () => new Date().toISOString().slice(0, 10);
export const ordinal = (n) => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
export const sname = (s) => [s.first_name, s.other_names, s.last_name].filter(Boolean).join(' ');
export const cname = (c) => (c ? (c.name + (c.arm ? ' ' + c.arm : '')).trim() : '');

// friendly database / server errors
export function errMsg(e) {
  const m = String((e && (e.message || e.error_description || e.error)) || e || 'Something went wrong');
  const c = e && e.code;
  if (c === '42501' || /row-level security|permission denied/i.test(m)) return /row-level/i.test(m) ? 'You are not allowed to do this.' : m.replace(/^.*?:\s*/, '') || 'You are not allowed to do this.';
  if (c === '23505') return 'That record already exists.';
  if (c === '23503') return m.includes('violates foreign key') ? 'This is linked to other records and cannot be changed.' : m;
  if (c === '23502') return 'A required field is empty.';
  if (c === '54000') return m;
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Cannot reach the server. Check your internet connection and try again.';
  if (/JWT expired|invalid JWT/i.test(m)) return 'Your session expired. Please sign in again.';
  return m;
}

export function toast(msg, kind = '') {
  let box = $('#toasts'); if (!box) { box = document.createElement('div'); box.id = 'toasts'; document.body.appendChild(box); }
  const t = document.createElement('div'); t.className = 'toast ' + kind; t.textContent = msg; t.setAttribute('role', 'status'); box.appendChild(t);
  setTimeout(() => t.remove(), kind === 'bad' ? 7000 : 3500);
}
export const fail = (e) => { console.error(e); toast(errMsg(e), 'bad'); };

// run an async action from a button: disables it, shows errors, never leaves it stuck
export async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { fail(e); } finally { if (btn) btn.disabled = false; }
}

export function modal({ title, body, buttons, wide = false, onOpen }) {
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.className = 'ov'; ov.setAttribute('role', 'dialog'); ov.setAttribute('aria-modal', 'true');
    const dlg = document.createElement('div'); dlg.className = 'dlg' + (wide ? ' wide' : ''); ov.appendChild(dlg);
    const bs = buttons || [{ label: 'Close', value: null }];
    mount(dlg, html`<h2>${title}</h2><div class="mbody">${body}</div><div class="acts">${bs.map((b, i) => html`<button type="button" class="btn ${b.cls || ''}" data-i="${i}">${b.label}</button>`)}</div>`);
    const close = (v) => { ov.remove(); document.removeEventListener('keydown', esc_); resolve(v); };
    const esc_ = (e) => { if (e.key === 'Escape') close(undefined); };
    document.addEventListener('keydown', esc_);
    dlg.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-i]'); if (!b) return;
      const def = bs[+b.dataset.i];
      if (def.validate) { b.disabled = true; try { const ok = await def.validate(dlg); if (ok === false) return; } catch (er) { fail(er); return; } finally { b.disabled = false; } }
      close(typeof def.value === 'function' ? def.value(dlg) : def.value);
    });
    document.body.appendChild(ov);
    const f = $('input,select,textarea', dlg); if (f) f.focus();
    if (onOpen) onOpen(dlg);
  });
}
export const confirmBox = (msg, label = 'Yes, continue', cls = 'pri') => modal({ title: 'Please confirm', body: html`<p>${msg}</p>`, buttons: [{ label: 'Cancel', value: false }, { label, value: true, cls }] });
export async function askReason(title, hint = 'Reason') {
  return modal({ title, body: html`<div class="fg"><label>${hint}</label><textarea id="why" maxlength="300"></textarea></div>`,
    buttons: [{ label: 'Cancel', value: null }, { label: 'Continue', cls: 'pri', value: (d) => $('#why', d).value.trim() || null, validate: (d) => { if (!$('#why', d).value.trim()) { toast('Please give a reason', 'bad'); return false; } } }] });
}

// ----- tables -----
export function table({ cols, rows, empty = 'Nothing here yet.', foot }) {
  if (!rows || !rows.length) return html`<div class="card mut c">${empty}</div>`;
  return html`<div class="tbl-wrap"><table><thead><tr>${cols.map((c) => html`<th class="${c.cls || ''}">${c.label}</th>`)}</tr></thead>
    <tbody>${rows.map((r, i) => html`<tr>${cols.map((c) => html`<td class="${c.cls || ''}">${c.render ? c.render(r, i) : r[c.k]}</td>`)}</tr>`)}</tbody>${foot ? html`<tfoot>${foot}</tfoot>` : ''}</table></div>`;
}
export const badge = (text, kind = '') => html`<span class="badge ${kind}">${text}</span>`;

// ----- forms -----
export function fieldHtml(f, v) {
  const val = v === undefined || v === null ? (f.default ?? '') : v;
  const id = 'f_' + f.k, req = f.required ? 'required' : '';
  let inp;
  if (f.type === 'select') inp = html`<select id="${id}" name="${f.k}" ${raw(req)}>${f.required ? '' : raw('<option value=""></option>')}${(f.options || []).map((o) => html`<option value="${o.v}" ${raw(String(o.v) === String(val) ? 'selected' : '')}>${o.t}</option>`)}</select>`;
  else if (f.type === 'textarea') inp = html`<textarea id="${id}" name="${f.k}" maxlength="${f.max || 2000}" ${raw(req)}>${val}</textarea>`;
  else if (f.type === 'checkbox') return html`<div class="fg ${f.full ? 'full' : ''}"><label><input type="checkbox" id="${id}" name="${f.k}" ${raw(val === true || val === 'true' ? 'checked' : '')}> ${f.label}</label>${f.help ? html`<div class="help">${f.help}</div>` : ''}</div>`;
  else inp = html`<input id="${id}" name="${f.k}" type="${f.type || 'text'}" value="${val}" ${raw(req)} ${raw(f.max ? 'maxlength="' + +f.max + '"' : '')} ${raw(f.min !== undefined ? 'min="' + +f.min + '"' : '')} ${raw(f.step ? 'step="' + esc(f.step) + '"' : '')} ${raw(f.readonly ? 'readonly' : '')} ${raw(f.type === 'number' ? 'inputmode="decimal"' : '')}>`;
  return html`<div class="fg ${f.full ? 'full' : ''}"><label for="${id}">${f.label}${f.required ? ' *' : ''}</label>${inp}${f.help ? html`<div class="help">${f.help}</div>` : ''}</div>`;
}
export const formHtml = (fields, vals = {}) => html`<form class="fgrid" novalidate>${fields.map((f) => fieldHtml(f, vals[f.k]))}</form>`;
export function readForm(root, fields) {
  const out = {};
  for (const f of fields) {
    const el = $('[name="' + f.k + '"]', root); if (!el) continue;
    let v = f.type === 'checkbox' ? el.checked : el.value.trim();
    if (f.required && (v === '' || v === null)) throw new Error(f.label + ' is required');
    if (f.type === 'number') { if (v === '') v = null; else { v = Number(v); if (!Number.isFinite(v)) throw new Error(f.label + ' must be a number'); if (f.min !== undefined && v < f.min) throw new Error(f.label + ' must be at least ' + f.min); } }
    else if (v === '' && f.type !== 'checkbox') v = null;
    out[f.k] = v;
  }
  return out;
}

// ----- misc -----
export function csv(name, rows) {
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };   // also blocks spreadsheet formula injection
  const blob = new Blob(['\ufeff' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
export const printPage = () => window.print();
export const debounce = (fn, ms = 250) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const groupBy = (arr, f) => arr.reduce((m, x) => { (m[f(x)] = m[f(x)] || []).push(x); return m; }, {});
export const opts = (arr, v, t) => arr.map((x) => ({ v: typeof v === 'function' ? v(x) : x[v], t: typeof t === 'function' ? t(x) : x[t] }));
export const tabs = (root, names, render, start = 0) => {
  const bar = document.createElement('div'); bar.className = 'tabs'; root.prepend(bar);
  const show = (i) => { bar.innerHTML = ''; names.forEach((n, j) => { const b = document.createElement('button'); b.textContent = n; b.className = j === i ? 'on' : ''; b.onclick = () => show(j); bar.appendChild(b); }); render(i); };
  show(start);
};

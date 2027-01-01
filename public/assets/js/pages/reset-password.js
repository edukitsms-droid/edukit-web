import { client } from '../core.js';
import { html, mount, $ } from '../ui.js';
const sb = await client();
const h = new URLSearchParams(location.hash.slice(1));
history.replaceState(null, '', location.pathname);          // remove the tokens from the address bar
const root = $('#app');
const card = (inner) => mount(root, html`<div class="pub"><div class="pubcard">${inner}</div></div>`);
if (h.get('access_token') && h.get('refresh_token')) {
  const r = await sb.auth.setSession({ access_token: h.get('access_token'), refresh_token: h.get('refresh_token') });
  if (r.error) h.delete('access_token');
}
const { data: { session } } = await sb.auth.getSession();
if (!session) card(html`<h1>Link expired</h1><p>This password link is invalid or has expired.</p><a class="btn pri" href="forgot-password.html">Get a new link</a>`);
else {
  card(html`<h1>Choose a password</h1><p class="mut">At least 10 characters. Use a phrase only you know.</p><div id="err" class="alert bad hide"></div>
    <form id="f"><div class="fg"><label for="p1">New password</label><input id="p1" type="password" autocomplete="new-password" minlength="10" required></div>
    <div class="fg"><label for="p2">Repeat password</label><input id="p2" type="password" autocomplete="new-password" required></div><button class="btn pri" style="width:100%">Save password</button></form>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const p = $('#p1').value, er = $('#err'); er.classList.add('hide');
    const bad = p.length < 10 ? 'Use at least 10 characters.' : /^\d+$/.test(p) ? 'Do not use only numbers.' : /^(password|1234567890|qwertyuiop)/i.test(p) ? 'That password is too easy to guess.' : p !== $('#p2').value ? 'The two passwords are different.' : '';
    if (bad) { er.textContent = bad; er.classList.remove('hide'); return; }
    const b = e.submitter; b.disabled = true;
    const r = await sb.auth.updateUser({ password: p });
    if (r.error) { er.textContent = r.error.message; er.classList.remove('hide'); b.disabled = false; return; }
    await sb.auth.signOut(); card(html`<h1>Password saved</h1><p>You can now sign in.</p><a class="btn pri" href="login.html">Sign in</a>`);
  };
}

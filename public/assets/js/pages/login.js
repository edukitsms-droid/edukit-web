import { client } from '../core.js';
import { html, mount, $, errMsg } from '../ui.js';

const sb = await client();
const qs = new URLSearchParams(location.search);
const msg = { idle: 'You were signed out because of inactivity.', noaccount: 'This login has no active school account. Contact your school.' }[qs.get('m')];
const root = $('#app');
const draw = (extra) => mount(root, html`<div class="pub"><div class="pubcard"><h1>Sign in</h1><p class="mut">School management portal</p>
  ${msg ? html`<div class="alert warn">${msg}</div>` : ''}<div id="err" class="alert bad hide" role="alert"></div>${extra || ''}
  <form id="f" autocomplete="on"><div class="fg"><label for="em">Email</label><input id="em" type="email" autocomplete="username" required></div>
  <div class="fg"><label for="pw">Password</label><input id="pw" type="password" autocomplete="current-password" required></div>
  <button class="btn pri" style="width:100%" id="go">Sign in</button></form><p class="sm mt"><a href="forgot-password.html">Forgot password?</a> · <a href="index.html">Home</a></p></div></div>`);
draw();
const showErr = (t) => { const e = $('#err'); e.textContent = t; e.classList.remove('hide'); };

async function finish() {
  const lvl = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
  if (lvl.data && lvl.data.nextLevel === 'aal2' && lvl.data.currentLevel !== 'aal2') return askCode();
  const r = await sb.rpc('whoami'); const me = r.data;
  const next = qs.get('next');
  const home = !me ? 'login.html' : me.role === 'owner' ? 'owner.html' : ['parent', 'student'].includes(me.role) ? 'portal.html' : 'dashboard.html';
  location.replace(next && /^[a-z0-9-]+\.html(\?[\w=&%.-]*)?$/i.test(next) ? next : home);
}
function askCode() {
  mount(root, html`<div class="pub"><div class="pubcard"><h1>2-step login</h1><p class="mut">Enter the 6-digit code from your authenticator app.</p><div id="err" class="alert bad hide"></div>
    <form id="c"><div class="fg"><input id="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" pattern="[0-9]{6}" required></div><button class="btn pri" style="width:100%">Verify</button></form></div></div>`);
  $('#c').onsubmit = async (e) => {
    e.preventDefault(); const b = e.submitter; b.disabled = true;
    try {
      const f = await sb.auth.mfa.listFactors(); const t = (f.data.totp || []).find((x) => x.status === 'verified');
      const r = await sb.auth.mfa.challengeAndVerify({ factorId: t.id, code: $('#code').value.trim() });
      if (r.error) throw r.error; await finish();
    } catch (er) { showErr('That code is not correct. Try again.'); b.disabled = false; }
  };
}
$('#f').onsubmit = async (e) => {
  e.preventDefault(); const b = $('#go'); b.disabled = true; $('#err').classList.add('hide');
  try {
    const r = await fetch('/.netlify/functions/auth-login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: $('#em').value.trim(), password: $('#pw').value }) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Could not sign in');
    const s = await sb.auth.setSession({ access_token: d.access_token, refresh_token: d.refresh_token });
    if (s.error) throw s.error;
    await finish();
  } catch (er) { showErr(errMsg(er)); b.disabled = false; }
};

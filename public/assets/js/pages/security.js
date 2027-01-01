import { boot, run, title } from '../layout.js';
import { ok } from '../core.js';
import { html, mount, $, toast, fail, busy, raw, esc } from '../ui.js';

run(async () => {
  const { sb, me, main } = await boot({ page: 'security', title: 'Security & password' });
  const need = new URLSearchParams(location.search).get('need') === 'mfa';
  const draw = async () => {
    const f = ok(await sb.auth.mfa.listFactors());
    const t = (f.totp || []).find((x) => x.status === 'verified');
    mount(main, html`${title('Security & password')}
      ${need && !me.mfa_ok ? html`<div class="alert warn"><b>Your school requires 2-step login.</b> Set it up below to continue using the system.</div>` : ''}
      <div class="card"><h2>2-step login ${t ? html`<span class="badge ok">On</span>` : html`<span class="badge warn">Off</span>`}</h2>
      <p class="mut">After your password you also type a 6-digit code from an authenticator app (Google Authenticator, Microsoft Authenticator, Authy). A stolen password alone is then useless.</p>
      ${t ? html`<button class="btn bad" id="off">Turn off 2-step login</button>` : html`<button class="btn pri" id="on">Set up 2-step login</button>`}<div id="setup"></div></div>
      <div class="card"><h2>Change password</h2><div id="perr" class="alert bad hide"></div><form id="pf" style="max-width:380px"><div class="fg"><label>New password</label><input id="p1" type="password" autocomplete="new-password" minlength="10" required><div class="help">At least 10 characters.</div></div>
      <div class="fg"><label>Repeat</label><input id="p2" type="password" autocomplete="new-password" required></div><button class="btn pri">Change password</button></form></div>`);
    const on = $('#on', main), off = $('#off', main);
    if (on) on.onclick = () => busy(on, async () => {
      const r = ok(await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Authenticator ' + Date.now() }));
      mount($('#setup'), html`<div class="mt"><p>1. Scan this picture with your authenticator app.</p><img src="${r.totp.qr_code}" alt="QR code" width="200" height="200"><p class="sm mut">Cannot scan? Type this key: <code>${r.totp.secret}</code></p>
        <p>2. Type the 6-digit code it shows:</p><form id="vf" class="flex"><input id="vc" inputmode="numeric" maxlength="6" style="width:140px" required><button class="btn pri">Confirm</button></form></div>`);
      $('#vf').onsubmit = (e) => { e.preventDefault(); busy(e.submitter, async () => {
        const c = ok(await sb.auth.mfa.challenge({ factorId: r.id }));
        ok(await sb.auth.mfa.verify({ factorId: r.id, challengeId: c.id, code: $('#vc').value.trim() }));
        await sb.auth.refreshSession(); await sb.rpc('log_security_event', { p_kind: 'mfa_enabled' }); toast('2-step login is on', 'ok'); setTimeout(() => { location.href = 'security.html'; }, 600); }); };
    });
    if (off) off.onclick = () => busy(off, async () => {
      if (me.school && me.school.require_mfa) throw new Error('Your school requires 2-step login, so it cannot be turned off.');
      ok(await sb.auth.mfa.unenroll({ factorId: t.id })); await sb.rpc('log_security_event', { p_kind: 'mfa_disabled' }); toast('Turned off', 'ok'); await draw(); });
    $('#pf').onsubmit = (e) => { e.preventDefault(); const p = $('#p1').value, er = $('#perr'); er.classList.add('hide');
      const bad = p.length < 10 ? 'Use at least 10 characters.' : /^\d+$/.test(p) ? 'Do not use only numbers.' : p !== $('#p2').value ? 'The two passwords are different.' : '';
      if (bad) { er.textContent = bad; er.classList.remove('hide'); return; }
      busy(e.submitter, async () => { ok(await sb.auth.updateUser({ password: p })); await sb.rpc('log_security_event', { p_kind: 'password_changed' }); e.target.reset(); toast('Password changed', 'ok'); }); };
  };
  await draw();
});

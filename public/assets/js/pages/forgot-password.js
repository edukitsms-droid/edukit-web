import { client } from '../core.js';
import { html, mount, $ } from '../ui.js';
const sb = await client();
mount($('#app'), html`<div class="pub"><div class="pubcard"><h1>Forgot password</h1><p class="mut">Enter your email. If an account exists we will send a reset link.</p><div id="ok" class="alert ok hide"></div>
  <form id="f"><div class="fg"><label for="em">Email</label><input id="em" type="email" required></div><button class="btn pri" style="width:100%">Send reset link</button></form><p class="sm mt"><a href="login.html">Back to sign in</a></p></div></div>`);
$('#f').onsubmit = async (e) => {
  e.preventDefault(); const b = e.submitter; b.disabled = true;
  await sb.auth.resetPasswordForEmail($('#em').value.trim(), { redirectTo: location.origin + '/reset-password.html' }).catch(() => {});
  const o = $('#ok'); o.textContent = 'If that email has an account, a reset link is on its way. Check your inbox (and spam).'; o.classList.remove('hide'); setTimeout(() => { b.disabled = false; }, 30000);   // same answer whether or not the account exists
};

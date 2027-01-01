import { html, mount, $, esc } from '../ui.js';
const id = new URLSearchParams(location.search).get('s') || '';
const root = $('#app');
const r = await fetch('/.netlify/functions/public-apply?s=' + encodeURIComponent(id)).catch(() => null);
const info = r && r.ok ? await r.json() : null;
if (!info) mount(root, html`<div class="pub"><div class="pubcard"><h1>Admission form</h1><p>This admission link is not valid. Please ask the school for the correct link.</p></div></div>`);
else {
  mount(root, html`<div class="pub"><div class="pubcard wide"><h1>${info.name}</h1><p class="mut">Admission application form</p><div id="msg" class="alert hide"></div>
  <form id="f" class="fgrid" novalidate>
   <div class="fg"><label>Child's first name *</label><input name="child_first_name" required maxlength="80"></div><div class="fg"><label>Child's last name *</label><input name="child_last_name" required maxlength="80"></div>
   <div class="fg"><label>Gender</label><select name="gender"><option value=""></option><option>Male</option><option>Female</option></select></div><div class="fg"><label>Date of birth</label><input type="date" name="date_of_birth"></div>
   <div class="fg"><label>Class applying for</label><select name="class_applied"><option value=""></option>${info.classes.map((c) => html`<option>${c}</option>`)}</select></div><div class="fg"><label>Previous school</label><input name="previous_school" maxlength="160"></div>
   <div class="fg"><label>Parent / guardian name *</label><input name="parent_name" required maxlength="120"></div><div class="fg"><label>Phone *</label><input name="parent_phone" type="tel" maxlength="30"></div>
   <div class="fg"><label>Email</label><input name="parent_email" type="email" maxlength="200"></div><div class="fg"><label>Home address</label><input name="address" maxlength="300"></div>
   <div class="fg full"><label>Anything else we should know?</label><textarea name="notes" maxlength="800"></textarea></div>
   <div class="hp" aria-hidden="true"><label>Website</label><input name="website" tabindex="-1" autocomplete="off"></div>
   <div class="full"><button class="btn pri" id="go">Submit application</button></div></form></div></div>`);
  $('#f').onsubmit = async (e) => {
    e.preventDefault(); const b = $('#go'); b.disabled = true; const m = $('#msg');
    const body = { school_id: id }; new FormData(e.target).forEach((v, k) => { body[k] = String(v); });
    const res = await fetch('/.netlify/functions/public-apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    if (res && res.ok) { mount($('#f').parentElement, html`<h1>Thank you</h1><div class="alert ok">Your application has been received. The school will contact you.</div>`); }
    else { m.className = 'alert bad'; m.textContent = d.error || 'Could not send. Please try again.'; b.disabled = false; }
  };
}

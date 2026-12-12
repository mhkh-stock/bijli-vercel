const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let districts=[];
async function post(u,b){const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return r.json();}
function info(){const d=districts.find(x=>x.name===$('district').value);if(!d)return;
 $('districtInfo').innerHTML=`${esc(d.province)}${d.disco?' · '+esc(d.disco):''} · `+(d.signup_open
  ?`signup open — CNIC must start with <b>${esc(d.cnic_prefix)}</b> (district-code check only, not identity/NADRA verification)`
  :'<b>signup not open yet</b> — CNIC district prefix not confirmed, so nobody can claim this district yet');}
async function grids(){const r=await fetch('/api/my/grids');const d=await r.json();
 if(d.error){$('grids').textContent=d.error;return;}
 $('grids').innerHTML=d.grids.length?d.grids.map(g=>`<p><button data-grid="${g.id}">${esc(g.name)}</button>${g.is_example?' <span class="badge warn">EXAMPLE</span>':''}</p>`).join('')
  :'No grids with a published schedule in '+esc(d.district)+' yet.';
 document.querySelectorAll('[data-grid]').forEach(b=>b.onclick=async()=>{
  const s=await (await fetch('/api/my/grid/'+b.dataset.grid+'/schedule')).json();
  $('sched').innerHTML=(s.example_warning?`<p class="badge warn">${esc(s.example_warning)}</p>`:'')+
   (s.schedule_stale?`<p class="note">⚠ Schedule last updated ${esc(s.schedule_updated_at)} (${s.schedule_age_days} days ago) — may be out of date.</p>`:'')+
   '<table><tr><th>Day</th><th>Off windows</th><th>Note</th></tr>'+
   s.schedule.map(x=>`<tr><td>${esc(x.day)}</td><td>${x.windows.map(w=>esc(w.start)+'–'+esc(w.end)).join(', ')||'—'}</td><td class="note">${esc(x.note)}</td></tr>`).join('')+'</table>'+
   `<div class="row"><div><label>Report now</label><select id="msgStatus"><option>off</option><option>on</option></select></div>
    <div><label>Note</label><input id="msgNote"></div></div><button id="msgGo">Post to my grid</button> <span id="msgOut" class="note"></span>`;
  $('msgGo').onclick=async()=>{const m=await post('/api/my/grid/'+b.dataset.grid+'/message',{status:$('msgStatus').value,note:$('msgNote').value});
   $('msgOut').textContent=m.error||'Posted.';};});}
async function me(){const d=await (await fetch('/api/auth/me')).json();
 $('me').textContent=d.logged_in?`Logged in: ${d.user.gmail} (${d.user.role}, ${d.user.district})`:'Not logged in.';
 if(d.logged_in&&d.user.role==='user')grids();}
$('district').onchange=info;
$('signup').onclick=async()=>{const d=await post('/api/auth/signup',{gmail:$('sGmail').value,password:$('sPw').value,
 cnic:$('sCnic').value,phone:$('sPhone').value,district:$('district').value});
 $('sOut').textContent=d.error||('Signed up. '+d.note);me();};
$('login').onclick=async()=>{const d=await post('/api/auth/login',{gmail:$('lGmail').value,password:$('lPw').value});
 $('me').textContent=d.error||'Logged in.';me();};
$('logout').onclick=async()=>{await post('/api/auth/logout',{});me();};
(async()=>{const d=await (await fetch('/api/districts')).json();districts=d.districts;
 $('district').innerHTML=districts.map(x=>`<option>${esc(x.name)}</option>`).join('');info();me();})();
// Enter in a field acts like its button (no <form> wrapper on this page).
[['sGmail','signup'],['sPw','signup'],['sCnic','signup'],['sPhone','signup'],
 ['lGmail','login'],['lPw','login']].forEach(([f,b])=>{
 $(f).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$(b).click();}});});

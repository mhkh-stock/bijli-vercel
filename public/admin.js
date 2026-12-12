const $=id=>document.getElementById(id);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function post(u,b){const r=await fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});return r.json();}
$('gLogin').onclick=async()=>{const d=await post('/api/auth/login',{gmail:$('gGmail').value,password:$('gPw').value});
 $('gOut').textContent=d.error||('Logged in as '+d.user.role+', '+d.user.district);};
$('myGrid').onclick=async()=>{const d=await (await fetch('/api/admin/my-grid')).json();
 if(d.error){$('gOut').textContent=d.error;return;}
 $('gList').innerHTML=`<p><b>${esc(d.grid.name)}</b> (${esc(d.grid.district)})${d.grid.is_example?' <span class="badge warn">EXAMPLE</span>':''}</p>`+
  d.schedule.map(s=>`<p>${esc(s.day)}: ${s.windows.map(w=>esc(w.start)+'–'+esc(w.end)).join(', ')} <span class="note">${esc(s.note)}</span></p>`).join('')+
  d.messages.map(m=>`<p class="note">${esc(m.created_at)} ${esc(m.reporter)}: ${esc(m.status)} ${esc(m.note)}</p>`).join('');};
$('publish').onclick=async()=>{const windows=$('wWin').value.split(',').map(s=>s.trim()).filter(Boolean)
  .map(s=>{const[a,b]=s.split('-');return{start:a,end:b};});
 const d=await post('/api/admin/schedule',{weekday:Number($('wDay').value),windows,note:$('wNote').value});
 $('gOut').textContent=d.error||'Published.';$('myGrid').click();};
const auth=()=>({Authorization:'Bearer '+$('code').value});
$('grids').onclick=async()=>{const d=await (await fetch('/api/master/grids',{headers:auth()})).json();
 $('mList').innerHTML=d.error?esc(d.error):d.grids.map(g=>`<p>#${g.id} ${esc(g.name)} — ${esc(g.district)}${g.is_example?' <span class="badge warn">EXAMPLE</span>':''}</p>`).join('');};
$('users').onclick=async()=>{const d=await (await fetch('/api/master/users',{headers:auth()})).json();
 $('mList').innerHTML=d.error?esc(d.error):d.users.map(u=>`<p>#${u.id} ${esc(u.gmail)} ${esc(u.role)} ${esc(u.district)}${u.grid_id?' grid '+u.grid_id:''}</p>`).join('');};
$('newGrid').onclick=async()=>{const d=await post('/api/master/grid',{district:$('nDistrict').value,name:$('nName').value,code:$('code').value});
 $('mOut').textContent=d.error||('Grid #'+d.grid.id+' created');};
$('newAdmin').onclick=async()=>{const d=await post('/api/master/admin',{gmail:$('aGmail').value,password:$('aPw').value,grid_id:Number($('aGrid').value),code:$('code').value});
 $('mOut').textContent=d.error||('Admin created for '+d.user.district);};
// Enter in a field acts like its button (no <form> wrapper on this page).
[['gGmail','gLogin'],['gPw','gLogin'],['wDay','publish'],['wWin','publish'],['wNote','publish'],
 ['nDistrict','newGrid'],['nName','newGrid'],['aGmail','newAdmin'],['aPw','newAdmin'],['aGrid','newAdmin']]
 .forEach(([f,b])=>{$(f).addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();$(b).click();}});});

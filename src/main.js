import './style.css';
import {
  supabase, isConfigured, usernameToInternalEmail,
  createMemberAccount, createManagementAccount, getAppLogo, uploadAppLogo
} from './supabase.js';

const app = document.querySelector('#app');
const roleNames = {
  ketua_ranting:'Ketua Ranting', sekretaris:'Sekretaris',
  pelatih:'Pelatih', bendahara:'Bendahara', anggota:'Anggota'
};
const menus = {
  ketua_ranting:['Dashboard','Data Anggota','Manajemen Akun Pengurus','Lokasi Latihan','Absensi','Kas & Keuangan','Jadwal & Agenda','Pengumuman','Galeri','Prestasi','Pengaturan'],
  sekretaris:['Dashboard','Data Anggota','Absensi','Jadwal & Agenda','Pengumuman','Galeri','Prestasi'],
  pelatih:['Dashboard','Data Anggota','Absensi','Jadwal & Agenda','Prestasi'],
  bendahara:['Dashboard','Kas & Keuangan','Laporan'],
  anggota:['Dashboard','Profil Saya','Absensi Saya','Kas Saya','Jadwal & Agenda','Pengumuman','Galeri','Prestasi Saya']
};
let profile=null, activeMenu='Dashboard', appLogo=null, accessibleLocations=[], selectedFinanceLocation=null;

const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const rupiah=v=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(Number(v)||0);
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const monthStart=()=>`${today().slice(0,7)}-01`;
const logoHTML=(cls='crest')=>appLogo?`<img src="${esc(appLogo)}" alt="Logo IKSPI KERASAKTI" class="${esc(cls)}" style="object-fit:contain;background:white">`:`<div class="${esc(cls)}">IK</div>`;
async function refreshAppLogo(){try{appLogo=await getAppLogo();}catch(e){console.error(e);appLogo=null;}}
function loginView(message=''){
  app.innerHTML=`<main class="login-page"><section class="login-card">${logoHTML()}<div class="overline">SISTEM MANAJEMEN PERGURUAN</div><h1>IKSPI <span>KERASAKTI</span></h1><p class="muted">Silakan masuk dengan akun organisasi Anda.</p>
  ${!isConfigured?'<div class="notice"><b>Database belum dihubungkan.</b><br>Periksa URL dan Publishable Key Supabase.</div>':''}
  <form id="login-form"><label>Username</label><input name="username" required minlength="3" maxlength="32" autocomplete="username" placeholder="Username"><label>Password</label><input name="password" type="password" required autocomplete="current-password" placeholder="Password"><button ${!isConfigured?'disabled':''}>Masuk</button></form>
  <p class="error">${esc(message)}</p><small>Jika lupa password atau akun belum aktif, hubungi pengurus yang berwenang.</small></section></main>`;
  document.querySelector('#login-form')?.addEventListener('submit',doLogin);
}
async function doLogin(e){
  e.preventDefault();const fd=new FormData(e.currentTarget),username=String(fd.get('username')||'').trim(),password=String(fd.get('password')||'');
  if(!/^[a-zA-Z0-9._-]{3,32}$/.test(username))return loginView('Format username tidak valid.');
  const {error}=await supabase.auth.signInWithPassword({email:usernameToInternalEmail(username),password});
  if(error)return loginView('Gagal login: '+error.message);
  activeMenu='Dashboard';await refreshAppLogo();await dashboardView();
}
async function getProfile(){
  const {data:{user},error:userError}=await supabase.auth.getUser();
  if(userError)return {profileError:userError.message};if(!user)return {profileError:'Sesi login tidak ditemukan.'};
  const {data,error}=await supabase.from('profiles').select('id,username,full_name,role,location_id,member_id,is_active,locations(name)').eq('id',user.id).single();
  if(error)return {profileError:error.message};if(!data)return {profileError:'Profil tidak ditemukan.'};
  if(!data.is_active)return {profileError:'Akun belum aktif. Hubungi admin.'};return data;
}
const isCentral=()=>profile?.role==='ketua_ranting';
const canManageMembers=()=>['ketua_ranting','sekretaris','pelatih'].includes(profile?.role);
const canManageLogo=()=>isCentral();
const usernameFromName=name=>String(name||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'.').replace(/^\.|\.$/g,'').slice(0,32);
async function getActiveLocations(){
  const {data,error}=await supabase.from('locations').select('id,name,is_active').eq('is_active',true).order('name');if(error)throw error;return data||[];
}
async function getAccessibleLocationIds(){
  if(isCentral()){const ls=await getActiveLocations();return ls.map(x=>x.id);}
  const {data,error}=await supabase.from('profile_locations').select('location_id').eq('profile_id',profile.id).eq('is_active',true);
  if(error)console.warn('profile_locations:',error.message);
  const ids=[...(data||[]).map(x=>x.location_id)];
  if(profile.location_id)ids.push(profile.location_id);
  return [...new Set(ids)];
}
async function getMemberData(){
  const ids=await getAccessibleLocationIds();
  let lq=supabase.from('locations').select('id,name').eq('is_active',true).order('name');
  let mq=supabase.from('members').select('id,member_no,full_name,whatsapp,belt_level,status,location_id,created_at');
  if(!isCentral()){if(!ids.length)return {locations:[],members:[]};lq=lq.in('id',ids);mq=mq.in('location_id',ids);}
  const [{data:locations,error:le},{data:members,error:me}]=await Promise.all([lq,mq]);
  if(le)throw le;if(me)throw me;return {locations:locations||[],members:members||[]};
}
async function countRows(table,filter=q=>q){let q=supabase.from(table).select('*',{count:'exact',head:true});const {count,error}=await filter(q);return error?'—':(count??0).toLocaleString('id-ID');}

async function dataAnggotaContent(){
 try{
  const {locations,members}=await getMemberData(),canAdd=canManageMembers(),locNames=Object.fromEntries(locations.map(x=>[x.id,x.name]));
  return `${canAdd?`<section class="panel" style="padding:20px"><h3>🥋 Tambah Anggota Baru</h3><p class="muted">Pendaftaran anggota sekaligus pembuatan akun login.</p>
  ${!locations.length?'<p class="error">Lokasi latihan belum tersedia.</p>':`<form id="member-form" style="display:flex;flex-direction:column;gap:9px">
  <label>Nama lengkap *</label><input name="full_name" id="member-full-name" required>
  <label>Username login *</label><input name="username" id="member-username" required minlength="3" maxlength="32"><small class="muted">Otomatis dibuat dari nama.</small>
  <label>Password awal *</label><input name="password" type="password" required minlength="8">
  <label>Lokasi latihan *</label><select name="location_id" required><option value="">Pilih lokasi</option>${locations.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>
  <label>Alamat</label><textarea name="address" rows="2"></textarea><label>Nomor WhatsApp</label><input name="whatsapp" type="tel">
  <label>Tanggal bergabung</label><input name="join_date" type="date"><label>Tingkat sabuk</label><input name="belt_level" placeholder="Contoh: Polos">
  <button id="save-member" type="submit">Simpan Anggota dan Buat Akun</button><p id="member-message" aria-live="polite"></p></form>`}</section>`:''}
  <section class="panel"><h3>Daftar Anggota</h3><p class="muted">Jumlah anggota ditemukan: ${members.length}</p>${!members.length?'<p>Belum ada data anggota.</p>':`<div style="overflow-x:auto"><table style="width:100%;min-width:700px;border-collapse:collapse"><thead><tr><th>No. Anggota</th><th>Nama</th><th>Lokasi</th><th>WhatsApp</th><th>Sabuk</th><th>Status</th></tr></thead><tbody>${members.map(m=>`<tr><td>${esc(m.member_no||'-')}</td><td>${esc(m.full_name)}</td><td>${esc(locNames[m.location_id]||'-')}</td><td>${esc(m.whatsapp||'-')}</td><td>${esc(m.belt_level||'-')}</td><td>${esc(m.status||'-')}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
 }catch(e){return `<section class="panel"><h3>Data Anggota</h3><p class="error">${esc(e.message)}</p></section>`;}
}
async function manajemenAkunContent(){
 if(!isCentral())return '<section class="panel"><p>Anda tidak memiliki izin.</p></section>';
 try{
  const [locations,res]=await Promise.all([getActiveLocations(),supabase.from('profiles').select('id,username,full_name,role,is_active').in('role',['sekretaris','pelatih','bendahara']).order('full_name')]);
  if(res.error)throw res.error;
  return `<section class="panel" style="padding:20px"><h3>Tambah Akun Pengurus</h3><p class="muted">Buat akun pengurus dan tetapkan beberapa lokasi.</p>
  ${!locations.length?'<p class="error">Tambahkan lokasi terlebih dahulu.</p>':`<form id="management-form" style="display:flex;flex-direction:column;gap:10px"><label>Nama lengkap *</label><input name="full_name" required><label>Username *</label><input name="username" required minlength="3" maxlength="32"><label>Password awal *</label><input name="password" type="password" required minlength="8"><label>Jabatan *</label><select name="role" required><option value="">Pilih jabatan</option><option value="sekretaris">Sekretaris</option><option value="pelatih">Pelatih</option><option value="bendahara">Bendahara</option></select><label>Lokasi penugasan *</label><div style="padding:12px;border:1px solid #cbd5e1;border-radius:10px">${locations.map(x=>`<label style="display:block"><input style="width:auto" type="checkbox" name="location_ids" value="${esc(x.id)}"> ${esc(x.name)}</label>`).join('')}</div><button id="save-management">Buat Akun Pengurus</button><p id="management-message"></p></form>`}</section>
  <section class="panel"><h3>Daftar Akun Pengurus</h3>${!(res.data||[]).length?'<p>Belum ada akun.</p>':`<div style="overflow:auto"><table><thead><tr><th>Nama</th><th>Username</th><th>Jabatan</th><th>Status</th></tr></thead><tbody>${res.data.map(a=>`<tr><td>${esc(a.full_name)}</td><td>${esc(a.username)}</td><td>${esc(roleNames[a.role])}</td><td>${a.is_active?'Aktif':'Nonaktif'}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
 }catch(e){return `<section class="panel"><p class="error">${esc(e.message)}</p></section>`;}
}
async function lokasiLatihanContent(){
 if(!isCentral())return '<section class="panel"><p>Anda tidak memiliki izin mengelola lokasi.</p></section>';
 const {data,error}=await supabase.from('locations').select('id,name,is_active').order('name');if(error)return `<section class="panel"><p class="error">${esc(error.message)}</p></section>`;
 return `<section class="panel" style="padding:20px"><h3>Tambah Lokasi Latihan</h3><form id="location-form"><label>Nama lokasi *</label><input name="name" required maxlength="150"><button id="save-location">Simpan Lokasi</button><p id="location-message"></p></form></section><section class="panel"><h3>Daftar Lokasi</h3><div style="overflow:auto"><table><thead><tr><th>Nama Lokasi</th><th>Status</th></tr></thead><tbody>${(data||[]).map(x=>`<tr><td>${esc(x.name)}</td><td>${x.is_active?'Aktif':'Nonaktif'}</td></tr>`).join('')}</tbody></table></div></section>`;
}

async function absensiContent(){
 if(!canManageMembers())return '<section class="panel"><p>Anda tidak memiliki izin mengelola absensi.</p></section>';
 try{const {locations}=await getMemberData();return `<section class="panel" style="padding:20px"><h3>🥋 Absensi Latihan</h3><form id="attendance-load-form" style="display:flex;flex-direction:column;gap:10px"><label>Lokasi latihan *</label><select name="location_id" required><option value="">Pilih lokasi</option>${locations.map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select><label>Tanggal latihan *</label><input type="date" name="meeting_date" value="${today()}" required><label>Nama kegiatan *</label><input name="title" value="Latihan rutin" required><button id="load-attendance">Tampilkan Daftar Anggota</button></form></section><div id="attendance-roster"></div>`;}catch(e){return `<section class="panel"><p class="error">${esc(e.message)}</p></section>`;}
}
async function loadAttendanceRoster(locationId,meetingDate,title){
 const target=document.querySelector('#attendance-roster');if(!target)return;target.innerHTML='<section class="panel">Memuat anggota...</section>';
 try{
  const [mr,meetR]=await Promise.all([
   supabase.from('members').select('id,member_no,full_name').eq('location_id',locationId).eq('status','aktif').order('full_name'),
   supabase.from('meetings').select('id').eq('location_id',locationId).eq('meeting_date',meetingDate).eq('title',title).maybeSingle()
  ]);
  if(mr.error)throw mr.error;if(meetR.error)throw meetR.error;
  const members=mr.data||[];let records=[];
  if(meetR.data){const r=await supabase.from('attendance').select('member_id,status,notes').eq('meeting_id',meetR.data.id);if(r.error)throw r.error;records=r.data||[];}
  const map=Object.fromEntries(records.map(x=>[x.member_id,x]));
  if(!members.length){target.innerHTML='<section class="panel">Tidak ada anggota aktif di lokasi ini.</section>';return;}
  target.innerHTML=`<section class="panel" style="padding:20px"><h3>Daftar Kehadiran</h3><p class="muted">${esc(meetingDate)} · ${esc(title)} · ${members.length} anggota</p><form id="attendance-save-form"><input type="hidden" name="location_id" value="${esc(locationId)}"><input type="hidden" name="meeting_date" value="${esc(meetingDate)}"><input type="hidden" name="title" value="${esc(title)}"><div style="display:flex;flex-direction:column;gap:10px">${members.map((m,i)=>{const r=map[m.id],s=r?.status||'hadir';return `<div class="attendance-row" data-member-id="${esc(m.id)}" style="padding:12px;border:1px solid #dbe2ea;border-radius:10px"><b>${i+1}. ${esc(m.full_name)}</b><small class="muted" style="display:block">${esc(m.member_no||'-')}</small><label>Status</label><select name="status"><option value="hadir" ${s==='hadir'?'selected':''}>Hadir</option><option value="izin" ${s==='izin'?'selected':''}>Izin</option><option value="sakit" ${s==='sakit'?'selected':''}>Sakit</option><option value="alfa" ${s==='alfa'?'selected':''}>Alfa</option></select><label>Catatan</label><input name="notes" value="${esc(r?.notes||'')}"></div>`;}).join('')}</div><button id="save-attendance">Simpan Absensi</button><p id="attendance-message" aria-live="polite"></p></form></section>`;
  document.querySelector('#attendance-save-form').addEventListener('submit',saveAttendance);
 }catch(e){target.innerHTML=`<section class="panel"><p class="error">${esc(e.message)}</p></section>`;}
}
async function saveAttendance(e){
 e.preventDefault();const form=e.currentTarget,btn=document.querySelector('#save-attendance'),msg=document.querySelector('#attendance-message'),fd=new FormData(form);
 const loc=fd.get('location_id'),date=fd.get('meeting_date'),title=String(fd.get('title')||'').trim();
 const rows=[...form.querySelectorAll('.attendance-row')].map(r=>({member_id:r.dataset.memberId,status:r.querySelector('[name=status]').value,notes:r.querySelector('[name=notes]').value.trim()||null}));
 btn.disabled=true;msg.textContent='Menyimpan...';
 try{
  const q=await supabase.from('meetings').select('id').eq('location_id',loc).eq('meeting_date',date).eq('title',title).maybeSingle();if(q.error)throw q.error;
  let meetingId=q.data?.id;
  if(!meetingId){const ins=await supabase.from('meetings').insert({location_id:loc,meeting_date:date,title,created_by:profile.id}).select('id').single();if(ins.error)throw ins.error;meetingId=ins.data.id;}
  const saved=await supabase.from('attendance').upsert(rows.map(r=>({...r,meeting_id:meetingId,recorded_by:profile.id})),{onConflict:'meeting_id,member_id'});if(saved.error)throw saved.error;
  msg.textContent=`Absensi ${rows.length} anggota berhasil disimpan.`;await loadAttendanceRoster(loc,date,title);
 }catch(err){msg.textContent='Gagal: '+err.message;btn.disabled=false;}
}

function pengaturanContent(){
 if(!canManageLogo())return '<section class="panel"><p>Anda tidak memiliki izin mengubah logo.</p></section>';
 return `<section class="panel" style="padding:20px"><h3>Pengaturan Logo Aplikasi</h3><div style="width:150px;height:150px;margin:16px auto;border:1px dashed #94a3b8;display:grid;place-items:center"><img id="logo-preview" src="${esc(appLogo||'')}" style="max-width:100%;max-height:100%;display:${appLogo?'block':'none'}"><span id="logo-placeholder" style="display:${appLogo?'none':'block'}">IK</span></div><form id="logo-form"><label>Pilih gambar logo</label><input id="logo-file" type="file" accept="image/png,image/jpeg,image/webp" required><small>Maksimal 5 MB.</small><button id="save-logo">Simpan Logo</button><p id="logo-message"></p></form></section>`;
}
/* KAS & KEUANGAN */
async function loadFinance(locationId){
 const start=monthStart(),end=today();
 const duesRes=await supabase.from('dues').select('id,meeting_id,member_id,amount,paid_amount,remaining_amount,members!inner(id,full_name,member_no),meetings!inner(id,title,meeting_date,location_id)').eq('meetings.location_id',locationId).gte('meetings.meeting_date',start).lte('meetings.meeting_date',end).order('meeting_id',{ascending:false});
 if(duesRes.error)throw duesRes.error;
 const dues=duesRes.data||[],ids=dues.map(x=>x.id);
 let payments=[];
 if(ids.length){const p=await supabase.from('payments').select('id,dues_id,amount,method,paid_at,note,receipt_url').in('dues_id',ids).order('paid_at',{ascending:false});if(p.error)throw p.error;payments=p.data||[];}
 const exp=await supabase.from('expenses').select('id,title,category,amount,expense_date,payment_method,description,receipt_url').eq('location_id',locationId).gte('expense_date',start).lte('expense_date',end).order('expense_date',{ascending:false});
 if(exp.error)throw exp.error;
 return {dues,payments,expenses:exp.data||[]};
}
async function kasKeuanganContent(){
 if(!['ketua_ranting','bendahara'].includes(profile.role))return '<section class="panel"><p>Akses tidak diizinkan.</p></section>';
 try{
  accessibleLocations=await getAccessibleLocationIds();
  let locations=await getActiveLocations();if(!isCentral())locations=locations.filter(x=>accessibleLocations.includes(x.id));
  if(!locations.length)return '<section class="panel"><p>Belum ada lokasi penugasan untuk akun ini.</p></section>';
  const chosen=locations.some(x=>x.id===selectedFinanceLocation)?selectedFinanceLocation:locations[0].id,finance=await loadFinance(chosen);
  return financeHTML(locations,chosen,finance);
 }catch(e){return `<section class="panel"><h3>Kas & Keuangan</h3><p class="error">${esc(e.message)}</p></section>`;}
}
function financeHTML(locations,locationId,data){
 const paid=data.payments.reduce((s,x)=>s+Number(x.amount||0),0),spent=data.expenses.reduce((s,x)=>s+Number(x.amount||0),0),outstanding=data.dues.reduce((s,x)=>s+Number(x.remaining_amount||0),0);
 const dueOptions=data.dues.filter(x=>Number(x.remaining_amount)>0).map(x=>`<option value="${esc(x.id)}" data-remaining="${Number(x.remaining_amount)}">${esc(x.members?.full_name)} · ${esc(x.meetings?.meeting_date)} · sisa ${rupiah(x.remaining_amount)}</option>`).join('');
 return `<section class="panel" style="padding:18px"><h3>Kas & Keuangan</h3><p class="muted">Periode berjalan: ${esc(monthStart())} sampai ${esc(today())}. Iuran Rp2.000 per pertemuan.</p><label>Lokasi latihan</label><select id="finance-location">${locations.map(x=>`<option value="${esc(x.id)}" ${x.id===locationId?'selected':''}>${esc(x.name)}</option>`).join('')}</select></section>
 <section class="stats"><article class="stat"><span>Pembayaran masuk</span><strong>${rupiah(paid)}</strong><small>Transaksi tercatat</small></article><article class="stat"><span>Pengeluaran</span><strong>${rupiah(spent)}</strong><small>Pengeluaran tercatat</small></article><article class="stat"><span>Sisa tagihan</span><strong>${rupiah(outstanding)}</strong><small>Belum dibayar</small></article><article class="stat"><span>Saldo kas</span><strong>${rupiah(paid-spent)}</strong><small>Pemasukan dikurangi pengeluaran</small></article></section>
 <section class="panel" style="padding:18px"><h3>Catat Pembayaran Iuran</h3>${!dueOptions?'<p>Tidak ada tagihan tersisa pada periode ini.</p>':`<form id="payment-form" style="display:flex;flex-direction:column;gap:9px"><label>Tagihan anggota *</label><select name="dues_id" id="payment-dues" required><option value="">Pilih tagihan</option>${dueOptions}</select><label>Nominal pembayaran (Rp) *</label><input name="amount" type="number" min="1" step="1" required><label>Metode pembayaran *</label><select name="method"><option value="tunai">Tunai</option><option value="transfer">Transfer bank</option><option value="ewallet">E-wallet</option></select><label>Tanggal pembayaran *</label><input name="paid_at" type="date" value="${today()}" required><label>Catatan</label><input name="note" maxlength="500"><button id="save-payment">Simpan Pembayaran</button><p id="payment-message" aria-live="polite"></p></form>`}</section>
 <section class="panel" style="padding:18px"><h3>Catat Pengeluaran</h3><form id="expense-form" style="display:flex;flex-direction:column;gap:9px"><input type="hidden" name="location_id" value="${esc(locationId)}"><label>Nama pengeluaran *</label><input name="title" required maxlength="180"><label>Kategori</label><select name="category"><option value="operasional">Operasional</option><option value="perlengkapan">Perlengkapan</option><option value="kegiatan">Kegiatan</option><option value="transportasi">Transportasi</option><option value="lainnya">Lainnya</option></select><label>Nominal (Rp) *</label><input name="amount" type="number" min="1" step="1" required><label>Tanggal *</label><input name="expense_date" type="date" value="${today()}" required><label>Metode pembayaran</label><select name="payment_method"><option value="tunai">Tunai</option><option value="transfer">Transfer bank</option><option value="ewallet">E-wallet</option></select><label>Keterangan</label><textarea name="description" rows="2"></textarea><button id="save-expense">Simpan Pengeluaran</button><p id="expense-message" aria-live="polite"></p></form></section>
 <section class="panel"><h3>Tagihan Anggota</h3>${!data.dues.length?'<p>Tidak ada tagihan pada periode ini.</p>':`<div style="overflow:auto"><table><thead><tr><th>Anggota</th><th>Tanggal</th><th>Tagihan</th><th>Dibayar</th><th>Sisa</th></tr></thead><tbody>${data.dues.map(d=>`<tr><td>${esc(d.members?.full_name||'-')}<small style="display:block">${esc(d.members?.member_no||'')}</small></td><td>${esc(d.meetings?.meeting_date||'-')}</td><td>${rupiah(d.amount)}</td><td>${rupiah(d.paid_amount)}</td><td>${rupiah(d.remaining_amount)}</td></tr>`).join('')}</tbody></table></div>`}</section>
 <section class="panel"><h3>Riwayat Pembayaran</h3>${!data.payments.length?'<p>Belum ada pembayaran.</p>':`<div style="overflow:auto"><table><thead><tr><th>Tanggal</th><th>Anggota</th><th>Nominal</th><th>Metode</th><th>Catatan</th></tr></thead><tbody>${data.payments.map(p=>{const d=data.dues.find(x=>x.id===p.dues_id);return `<tr><td>${esc(p.paid_at||'-')}</td><td>${esc(d?.members?.full_name||'-')}</td><td>${rupiah(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.note||'-')}</td></tr>`;}).join('')}</tbody></table></div>`}</section>
 <section class="panel"><h3>Riwayat Pengeluaran</h3>${!data.expenses.length?'<p>Belum ada pengeluaran.</p>':`<div style="overflow:auto"><table><thead><tr><th>Tanggal</th><th>Uraian</th><th>Kategori</th><th>Nominal</th><th>Metode</th></tr></thead><tbody>${data.expenses.map(x=>`<tr><td>${esc(x.expense_date)}</td><td>${esc(x.title)}</td><td>${esc(x.category)}</td><td>${rupiah(x.amount)}</td><td>${esc(x.payment_method)}</td></tr>`).join('')}</tbody></table></div>`}</section>`;
}
async function kasSayaContent(){
 if(profile.role!=='anggota'||!profile.member_id)return '<section class="panel"><h3>Kas Saya</h3><p>Data anggota pada profil akun belum terhubung. Hubungi pengurus.</p></section>';
 try{
  const r=await supabase.from('dues').select('id,amount,paid_amount,remaining_amount,meetings!inner(title,meeting_date),payments(id,amount,method,paid_at,note)').eq('member_id',profile.member_id).order('created_at',{ascending:false});
  if(r.error)throw r.error;const rows=r.data||[],total=rows.reduce((s,x)=>s+Number(x.amount||0),0),paid=rows.reduce((s,x)=>s+Number(x.paid_amount||0),0);
  return `<section class="stats"><article class="stat"><span>Total tagihan</span><strong>${rupiah(total)}</strong></article><article class="stat"><span>Sudah dibayar</span><strong>${rupiah(paid)}</strong></article><article class="stat"><span>Sisa tagihan</span><strong>${rupiah(total-paid)}</strong></article></section><section class="panel"><h3>Rincian Iuran Saya</h3>${!rows.length?'<p>Belum ada tagihan.</p>':`<div style="overflow:auto"><table><thead><tr><th>Tanggal</th><th>Kegiatan</th><th>Tagihan</th><th>Dibayar</th><th>Sisa</th></tr></thead><tbody>${rows.map(x=>`<tr><td>${esc(x.meetings?.meeting_date||'-')}</td><td>${esc(x.meetings?.title||'-')}</td><td>${rupiah(x.amount)}</td><td>${rupiah(x.paid_amount)}</td><td>${rupiah(x.remaining_amount)}</td></tr>`).join('')}</tbody></table></div>`}</section><section class="panel"><h3>Riwayat Pembayaran Saya</h3>${rows.flatMap(x=>(x.payments||[]).map(p=>({...p,meeting_date:x.meetings?.meeting_date}))).length?`<div style="overflow:auto"><table><thead><tr><th>Tanggal</th><th>Nominal</th><th>Metode</th><th>Catatan</th></tr></thead><tbody>${rows.flatMap(x=>(x.payments||[]).map(p=>({...p}))).map(p=>`<tr><td>${esc(p.paid_at||'-')}</td><td>${rupiah(p.amount)}</td><td>${esc(p.method)}</td><td>${esc(p.note||'-')}</td></tr>`).join('')}</tbody></table></div>`:'<p>Belum ada pembayaran.</p>'}</section>`;
 }catch(e){return `<section class="panel"><p class="error">${esc(e.message)}</p></section>`;}
}
async function laporanContent(){return kasKeuanganContent();}
async function dashboardView(){
 const result=await getProfile();
 if(result?.profileError){await supabase.auth.signOut();profile=null;return loginView('Gagal membaca profil: '+result.profileError);}
 profile=result;
 const roleMenu=menus[profile.role]||['Dashboard'];if(!roleMenu.includes(activeMenu))activeMenu='Dashboard';
 let stats={members:'—',locations:'—',meetings:'—',dues:'—'};
 try{
  const ids=await getAccessibleLocationIds();
  if(isCentral()){
   [stats.members,stats.locations,stats.meetings]=await Promise.all([countRows('members',q=>q.eq('status','aktif')),countRows('locations',q=>q.eq('is_active',true)),countRows('meetings')]);
  }else if(ids.length){
   [stats.members,stats.locations,stats.meetings]=await Promise.all([countRows('members',q=>q.eq('status','aktif').in('location_id',ids)),countRows('locations',q=>q.in('id',ids)),countRows('meetings',q=>q.in('location_id',ids))]);
  }
  if(profile.role==='ketua_ranting'||profile.role==='bendahara'){
   let q=supabase.from('dues').select('id,remaining_amount,meetings!inner(location_id)',{count:'exact',head:true}).gt('remaining_amount',0);
   if(!isCentral()&&ids.length)q=q.in('meetings.location_id',ids);
   const r=await q;stats.dues=r.error?'—':(r.count??0).toLocaleString('id-ID');
  }else stats.dues='—';
 }catch(e){console.warn('Dashboard stats:',e);}
 let content='';
 if(activeMenu==='Dashboard')content=`<section class="stats"><article class="stat"><span>Anggota aktif</span><strong>${stats.members}</strong><small>Data anggota</small></article><article class="stat"><span>Lokasi latihan</span><strong>${stats.locations}</strong><small>Lokasi dalam akses</small></article><article class="stat"><span>Pertemuan tercatat</span><strong>${stats.meetings}</strong><small>Riwayat latihan</small></article><article class="stat"><span>Tagihan belum lunas</span><strong>${stats.dues}</strong><small>Tagihan anggota</small></article></section><section class="panel"><h3>Akses dan keamanan</h3><p>Menu disesuaikan dengan jabatan akun. Pembatasan data tetap harus diterapkan melalui kebijakan RLS Supabase.</p><p class="muted">Lokasi akun: <b>${esc(profile.locations?.name||(isCentral()?'Seluruh lokasi':'Lokasi penugasan'))}</b></p></section>`;
 else if(activeMenu==='Data Anggota')content=await dataAnggotaContent();
 else if(activeMenu==='Manajemen Akun Pengurus')content=await manajemenAkunContent();
 else if(activeMenu==='Lokasi Latihan')content=await lokasiLatihanContent();
 else if(activeMenu==='Absensi')content=await absensiContent();
 else if(activeMenu==='Kas & Keuangan')content=await kasKeuanganContent();
 else if(activeMenu==='Laporan')content=await laporanContent();
 else if(activeMenu==='Kas Saya')content=await kasSayaContent();
 else if(activeMenu==='Pengaturan')content=pengaturanContent();
 else content=`<section class="panel"><h3>${esc(activeMenu)}</h3><p>Modul ini belum diaktifkan.</p><p class="muted">${esc(profile.username)} · ${esc(roleNames[profile.role]||profile.role)}</p></section>`;
 app.innerHTML=`<div class="layout"><aside class="sidebar"><div class="brand">${logoHTML('crest small')}<div><b>IKSPI</b><span>KERASAKTI</span></div></div><div class="nav-label">MENU UTAMA</div><nav>${roleMenu.map(m=>`<button class="nav-item ${m===activeMenu?'selected':''}" data-menu="${esc(m)}">${esc(m)}</button>`).join('')}</nav><button id="logout" class="logout">Keluar akun</button></aside><main class="main"><header class="topbar"><div><div class="overline">SISTEM MANAJEMEN PERGURUAN</div><h1>${esc(activeMenu)}</h1></div><div class="user-chip"><div class="avatar">${esc((profile.full_name||'I').slice(0,1).toUpperCase())}</div><div><b>${esc(profile.full_name||profile.username)}</b><small>${esc(roleNames[profile.role]||profile.role)}</small></div></div></header><section class="welcome"><div><span class="pill">${esc(roleNames[profile.role]||profile.role)}</span><h2>Selamat datang, ${esc(profile.full_name||profile.username)}!</h2><p>Kelola kegiatan perguruan dengan tertib dan terdata.</p></div><div class="welcome-mark">🥋</div></section>${content}<footer>IKSPI KERASAKTI · Sistem Manajemen Perguruan</footer></main></div>`;
 document.querySelectorAll('[data-menu]').forEach(b=>b.addEventListener('click',()=>{activeMenu=b.dataset.menu;dashboardView();}));
 document.querySelector('#logout')?.addEventListener('click',async()=>{await supabase.auth.signOut();profile=null;activeMenu='Dashboard';loginView();});
 bindForms();
}
function bindForms(){
 const attendanceLoad=document.querySelector('#attendance-load-form');
 attendanceLoad?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(attendanceLoad),b=document.querySelector('#load-attendance');b.disabled=true;await loadAttendanceRoster(fd.get('location_id'),fd.get('meeting_date'),String(fd.get('title')||'').trim());b.disabled=false;});
 const memberForm=document.querySelector('#member-form');
 if(memberForm){
  const n=document.querySelector('#member-full-name'),u=document.querySelector('#member-username');
  n.addEventListener('input',()=>{if(!u.dataset.edited)u.value=usernameFromName(n.value);});u.addEventListener('input',()=>u.dataset.edited='true');
  memberForm.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(memberForm),b=document.querySelector('#save-member'),m=document.querySelector('#member-message'),data={full_name:String(fd.get('full_name')||'').trim(),username:String(fd.get('username')||'').trim().toLowerCase(),password:String(fd.get('password')||''),location_id:String(fd.get('location_id')||''),address:String(fd.get('address')||'').trim(),whatsapp:String(fd.get('whatsapp')||'').trim(),join_date:String(fd.get('join_date')||''),belt_level:String(fd.get('belt_level')||'').trim()};if(data.password.length<8){m.textContent='Password minimal 8 karakter.';return;}b.disabled=true;m.textContent='Membuat anggota dan akun...';try{const r=await createMemberAccount(data);m.textContent=`Berhasil. No anggota: ${r.member_no}; username: ${r.username}.`;await dashboardView();}catch(err){m.textContent='Gagal: '+err.message;b.disabled=false;}});
 }
 const management=document.querySelector('#management-form');
 management?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(management),b=document.querySelector('#save-management'),m=document.querySelector('#management-message'),location_ids=fd.getAll('location_ids'),data={full_name:String(fd.get('full_name')||'').trim(),username:String(fd.get('username')||'').trim().toLowerCase(),password:String(fd.get('password')||''),role:String(fd.get('role')||''),location_ids};if(data.password.length<8||!location_ids.length){m.textContent='Password minimal 8 karakter dan pilih lokasi.';return;}b.disabled=true;try{const r=await createManagementAccount(data);m.textContent='Akun berhasil dibuat: '+(r?.username||data.username);await dashboardView();}catch(err){m.textContent='Gagal: '+err.message;b.disabled=false;}});
 const location=document.querySelector('#location-form');
 location?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(location),b=document.querySelector('#save-location'),m=document.querySelector('#location-message');b.disabled=true;try{const r=await supabase.from('locations').insert({name:String(fd.get('name')||'').trim(),is_active:true});if(r.error)throw r.error;m.textContent='Lokasi berhasil ditambahkan.';await dashboardView();}catch(err){m.textContent='Gagal: '+err.message;b.disabled=false;}});
 const logoForm=document.querySelector('#logo-form');
 if(logoForm){
  const file=document.querySelector('#logo-file'),preview=document.querySelector('#logo-preview'),placeholder=document.querySelector('#logo-placeholder'),msg=document.querySelector('#logo-message'),btn=document.querySelector('#save-logo');
  file.addEventListener('change',()=>{const f=file.files?.[0];if(!f)return;if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>5*1024*1024){msg.textContent='Pilih PNG/JPG/WEBP maksimal 5 MB.';file.value='';return;}preview.src=URL.createObjectURL(f);preview.style.display='block';placeholder.style.display='none';});
  logoForm.addEventListener('submit',async e=>{e.preventDefault();const f=file.files?.[0];if(!f){msg.textContent='Pilih logo terlebih dahulu.';return;}btn.disabled=true;try{appLogo=await uploadAppLogo(f);await dashboardView();}catch(err){msg.textContent='Gagal: '+err.message;btn.disabled=false;}});
 }
 const financeLocation=document.querySelector('#finance-location');
 financeLocation?.addEventListener('change',()=>{selectedFinanceLocation=financeLocation.value;dashboardView();});
 bindFinanceForms();
}
function bindFinanceForms(){
 const payment=document.querySelector('#payment-form');
 payment?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(payment),b=document.querySelector('#save-payment'),m=document.querySelector('#payment-message'),duesId=String(fd.get('dues_id')||''),amount=Number(fd.get('amount'));const opt=document.querySelector('#payment-dues')?.selectedOptions[0],remaining=Number(opt?.dataset.remaining||0);if(!duesId||!Number.isInteger(amount)||amount<=0||amount>remaining){m.textContent=`Nominal harus lebih dari 0 dan tidak melebihi sisa tagihan (${rupiah(remaining)}).`;return;}b.disabled=true;try{const r=await supabase.from('payments').insert({dues_id:duesId,amount,method:String(fd.get('method')),paid_at:String(fd.get('paid_at')),note:String(fd.get('note')||'').trim()||null,received_by:profile.id});if(r.error)throw r.error;m.textContent='Pembayaran berhasil dicatat.';await dashboardView();}catch(err){m.textContent='Gagal: '+err.message;b.disabled=false;}});
 const expense=document.querySelector('#expense-form');
 expense?.addEventListener('submit',async e=>{e.preventDefault();const fd=new FormData(expense),b=document.querySelector('#save-expense'),m=document.querySelector('#expense-message'),amount=Number(fd.get('amount'));if(!Number.isInteger(amount)||amount<=0){m.textContent='Nominal harus berupa angka lebih dari 0.';return;}b.disabled=true;try{const r=await supabase.from('expenses').insert({location_id:String(fd.get('location_id')),title:String(fd.get('title')).trim(),category:String(fd.get('category')),amount,expense_date:String(fd.get('expense_date')),payment_method:String(fd.get('payment_method')),description:String(fd.get('description')||'').trim()||null,recorded_by:profile.id});if(r.error)throw r.error;m.textContent='Pengeluaran berhasil dicatat.';await dashboardView();}catch(err){m.textContent='Gagal: '+err.message;b.disabled=false;}});
}
async function initializeApp(){
 if(!isConfigured){loginView();return;}await refreshAppLogo();
 supabase.auth.onAuthStateChange((_event,session)=>{if(!session){profile=null;activeMenu='Dashboard';loginView();}});
 const {data:{session}}=await supabase.auth.getSession();if(session)await dashboardView();else loginView();
}
initializeApp();

import {
  supabase,
  isConfigured,
  usernameToInternalEmail,
  createMemberAccount,
  createManagementAccount,
  manageManagementAccount,
  getAppLogo,
  uploadAppLogo
} from './supabase.js';
const app = document.querySelector('#app');

const roleNames = {
  ketua_ranting:'Ketua Ranting',
  sekretaris:'Sekretaris',
  pelatih:'Pelatih',
  bendahara:'Bendahara',
  anggota:'Anggota'
};

const menus = {
  ketua_ranting:['Dashboard','Data Anggota','Manajemen Akun Pengurus','Lokasi Latihan','Absensi','Kas & Keuangan','Jadwal & Agenda','Pengumuman','Galeri','Prestasi','Pengaturan'],
  sekretaris:['Dashboard','Data Anggota','Absensi','Jadwal & Agenda','Pengumuman','Galeri','Prestasi'],
  pelatih:['Dashboard','Data Anggota','Absensi','Jadwal & Agenda','Prestasi'],
  bendahara:['Dashboard','Kas & Keuangan','Laporan'],
  anggota:['Dashboard','Profil Saya','Absensi Saya','Kas Saya','Jadwal & Agenda','Pengumuman','Galeri','Prestasi Saya']
};

let profile=null;
let activeMenu='Dashboard';
let appLogo=null;
let accessibleLocations=[];
let selectedFinanceLocation=null;
let editingEventId=null;
let editingAnnouncementId=null;
let editingAchievementId=null;
let editingMemberId=null;

const canManageAnnouncements=()=>[
  'ketua_ranting',
  'sekretaris'
].includes(profile?.role);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({
  '&':'&amp;',
  '<':'&lt;',
  '>':'&gt;',
  '"':'&quot;',
  "'":'&#39;'
}[c]));

const rupiah=v=>new Intl.NumberFormat('id-ID',{
  style:'currency',
  currency:'IDR',
  maximumFractionDigits:0
}).format(Number(v)||0);

const today=()=>{
  const d=new Date();
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

const monthStart=()=>`${today().slice(0,7)}-01`;

const logoHTML=(cls='crest')=>appLogo
  ? `<img src="${esc(appLogo)}" alt="Logo IKSPI KERASAKTI" class="${esc(cls)}" style="object-fit:contain;background:white">`
  : `<div class="${esc(cls)}">IK</div>`;

async function refreshAppLogo(){
  try{
    appLogo=await getAppLogo();
  }catch(e){
    console.error(e);
    appLogo=null;
  }
}

function loginView(message=''){
  app.innerHTML=`
    <main class="login-page">
      <section class="login-card">
        ${logoHTML()}
        <div class="overline">SISTEM MANAJEMEN PERGURUAN</div>
        <h1>IKSPI <span>KERASAKTI</span></h1>
        <p class="muted">Silakan masuk dengan akun organisasi Anda.</p>

        ${!isConfigured?`
          <div class="notice">
            <b>Database belum dihubungkan.</b><br>
            Periksa URL dan Publishable Key Supabase.
          </div>
        `:''}

        <form id="login-form">
          <label>Username</label>
          <input name="username" required minlength="3" maxlength="32"
            autocomplete="username" placeholder="Username">

          <label>Password</label>
          <input name="password" type="password" required
            autocomplete="current-password" placeholder="Password">

          <button ${!isConfigured?'disabled':''}>Masuk</button>
        </form>

        <p class="error">${esc(message)}</p>
        <small>Jika lupa password atau akun belum aktif, hubungi pengurus yang berwenang.</small>
      </section>
    </main>
  `;

  document.querySelector('#login-form')?.addEventListener('submit',doLogin);
}

async function doLogin(e){
  e.preventDefault();

  const fd=new FormData(e.currentTarget);
  const username=String(fd.get('username')||'').trim();
  const password=String(fd.get('password')||'');

  if(!/^[a-zA-Z0-9._-]{3,32}$/.test(username)){
    return loginView('Format username tidak valid.');
  }

  const {error}=await supabase.auth.signInWithPassword({
    email:usernameToInternalEmail(username),
    password
  });

  if(error)return loginView('Gagal login: '+error.message);

  activeMenu='Dashboard';
  await refreshAppLogo();
  await dashboardView();
}

async function getProfile(){
  const {data:{user},error:userError}=await supabase.auth.getUser();

  if(userError)return {profileError:userError.message};
  if(!user)return {profileError:'Sesi login tidak ditemukan.'};

  const {data,error}=await supabase
    .from('profiles')
    .select('id,username,full_name,role,location_id,member_id,is_active,is_deleted,photo_url,locations(name)')
    .eq('id',user.id)
    .single();

  if(error)return {profileError:error.message};
  if(!data)return {profileError:'Profil tidak ditemukan.'};
  if(data.is_deleted)return {profileError:'Akun ini sudah dihapus permanen.'};
  if(!data.is_active)return {profileError:'Akun belum aktif. Hubungi admin.'};

  return data;
}

const isCentral=()=>profile?.role==='ketua_ranting';

const canManageMembers=()=>[
  'ketua_ranting','sekretaris','pelatih'
].includes(profile?.role);
const canEditMembers=()=>[
  'ketua_ranting',
  'sekretaris'
].includes(profile?.role);
const canManageLogo=()=>isCentral();

const canManageEvents=()=>[
  'ketua_ranting','sekretaris','pelatih'
].includes(profile?.role);

const usernameFromName=name=>String(name||'')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g,'')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g,'.')
  .replace(/^\.|\.$/g,'')
  .slice(0,32);

async function getActiveLocations(){
  const {data,error}=await supabase
    .from('locations')
    .select('id,name,is_active')
    .eq('is_active',true)
    .order('name');

  if(error)throw error;
  return data||[];
}

async function getAccessibleLocationIds(){
  if(isCentral()){
    const ls=await getActiveLocations();
    return ls.map(x=>x.id);
  }

  const {data,error}=await supabase
    .from('profile_locations')
    .select('location_id')
    .eq('profile_id',profile.id)
    .eq('is_active',true);

  if(error)console.warn('profile_locations:',error.message);

  const ids=[...(data||[]).map(x=>x.location_id)];

  if(profile.location_id)ids.push(profile.location_id);

  return [...new Set(ids)];
}


async function getMemberData(){
  const ids=await getAccessibleLocationIds();

  let lq=supabase
    .from('locations')
    .select('id,name')
    .eq('is_active',true)
    .order('name');

  let mq=supabase
    .from('members')
    .select('id,member_no,full_name,photo_url,address,whatsapp,join_date,belt_level,status,location_id,created_at')
    .eq('is_deleted',false);

  if(!isCentral()){
    if(!ids.length)return {locations:[],members:[]};

    lq=lq.in('id',ids);
    mq=mq.in('location_id',ids);
  }

  const [
    {data:locations,error:le},
    {data:members,error:me}
  ]=await Promise.all([lq,mq]);

  if(le)throw le;
  if(me)throw me;

  return {
    locations:locations||[],
    members:members||[]
  };
}


async function countRows(table,filter=q=>q){
  let q=supabase.from(table).select('*',{
    count:'exact',
    head:true
  });

  const {count,error}=await filter(q);

  return error?'—':(count??0).toLocaleString('id-ID');
}

/* =========================
   DATA ANGGOTA
========================= */
  
async function dataAnggotaContent(){
  try{
    const {locations,members}=await getMemberData();
    const canAdd=canManageMembers();

    const locNames=Object.fromEntries(
      locations.map(x=>[x.id,x.name])
    );

    const {data:accounts,error:accountError}=await supabase
      .from('profiles')
      .select('id,member_id,username,is_active,is_deleted')
      .eq('role','anggota');

    if(accountError)throw accountError;

    const accountMap=Object.fromEntries(
      (accounts||[]).map(a=>[a.member_id,a])
    );

    console.log('DATA AKUN ANGGOTA:',accounts);
    console.log('PETA AKUN ANGGOTA:',accountMap);

    return `
      ${canAdd?`
        <section class="panel" style="padding:20px">
          <h3>🥋 Tambah Anggota Baru</h3>
          <p class="muted">Pendaftaran anggota sekaligus pembuatan akun login.</p>

          ${!locations.length?`
            <p class="error">Lokasi latihan belum tersedia.</p>
          `:`
            <form id="member-form" style="display:flex;flex-direction:column;gap:9px">

              <label>Foto Profil Anggota</label>
              <input
                type="file"
                name="member_photo"
                id="member-photo"
                accept="image/jpeg,image/png,image/webp"
              >
              <small class="muted">Format JPG, PNG, atau WEBP. Maksimal 2 MB.</small>

              <img
                id="member-photo-preview"
                alt="Pratinjau foto anggota"
                style="display:none;width:110px;height:110px;object-fit:cover;border-radius:50%;border:2px solid #2563eb"
              >

              <label>Nama lengkap *</label>
              <input name="full_name" id="member-full-name" required>

              <label>Username login *</label>
              <input name="username" id="member-username" required minlength="3" maxlength="32">
              <small class="muted">Otomatis dibuat dari nama.</small>

              <label>Password awal *</label>
              <input name="password" type="password" required minlength="8">

              <label>Lokasi latihan *</label>
              <select name="location_id" required>
                <option value="">Pilih lokasi</option>
                ${locations.map(x=>`
                  <option value="${esc(x.id)}">${esc(x.name)}</option>
                `).join('')}
              </select>

              <label>Alamat</label>
              <textarea name="address" rows="2"></textarea>

              <label>Nomor WhatsApp</label>
              <input name="whatsapp" type="tel">

              <label>Tanggal bergabung</label>
              <input name="join_date" type="date">

              <label>Tingkat sabuk</label>
              <input name="belt_level" placeholder="Contoh: Polos">

              <button id="save-member" type="submit">Simpan Anggota dan Buat Akun</button>
              <p id="member-message" aria-live="polite"></p>
            </form>
          `}
        </section>
      `:''}

      <section class="panel" id="member-list-panel">
        <h3>Daftar Anggota</h3>
        <p class="muted">Jumlah anggota ditemukan: ${members.length}</p>

        ${!members.length?`
          <p>Belum ada data anggota.</p>
        `:`
          <div style="overflow-x:auto">
            <table style="width:100%;min-width:850px;border-collapse:collapse">
              <thead>
                <tr>
                  <th>No. Anggota</th>
                  <th>Nama</th>
                  <th>Lokasi</th>
                  <th>WhatsApp</th>
                  <th>Alamat</th>
                  <th>Sabuk</th>
                  <th>Status Anggota</th>
                  <th>Status Akun</th>
                  ${canAdd||canEditMembers()?'<th>Tindakan</th>':''}
                </tr>
              </thead>
              <tbody>
                ${members.map(m=>{
                  const a=accountMap[m.id];

                  let accountStatus='Belum memiliki akun';

                  if(a?.is_deleted){
                    accountStatus='Dihapus permanen';
                  }else if(a?.is_active){
                    accountStatus='Aktif';
                  }else if(a){
                    accountStatus='Nonaktif';
                  }

                  return `
                    <tr>
                      <td>${esc(m.member_no||'-')}</td>
                      <td>${esc(m.full_name)}</td>
                      <td>${esc(locNames[m.location_id]||'-')}</td>
                      <td>${esc(m.whatsapp||'-')}</td>
                      <td>${esc(m.address||'-')}</td>
                      <td>${esc(m.belt_level||'-')}</td>
                      <td>${esc(m.status||'-')}</td>
                      <td>${esc(accountStatus)}</td>

                      ${canAdd||canEditMembers()?`
                        <td>
                          ${canEditMembers()?`
                            <button type="button"
                              data-edit-member="${esc(m.id)}"
                              style="background:#2563eb;color:white">
                              Edit Data
                            </button>
                          `:''}

                          ${canAdd&&a&&!a.is_deleted?`
                            <div style="display:flex;gap:6px;flex-wrap:wrap">
                              ${a.is_active?`
                                <button type="button"
                                  data-member-account-action="deactivate"
                                  data-profile-id="${esc(a.id)}"
                                  style="background:#d97706;color:white">
                                  Nonaktifkan
                                </button>
                              `:`
                                <button type="button"
                                  data-member-account-action="activate"
                                  data-profile-id="${esc(a.id)}"
                                  style="background:#15803d;color:white">
                                  Aktifkan Kembali
                                </button>
                              `}

                              <button type="button"
                                data-member-account-action="delete"
                                data-profile-id="${esc(a.id)}"
                                style="background:#dc2626;color:white">
                                Hapus Permane
                              </button>
                            </div>
                          `:a?.is_deleted?'—':'Belum ada akun'}
                        </td>
                      `:''}
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;
  }catch(e){
    return `
      <section class="panel">
        <h3>Data Anggota</h3>
        <p class="error">${esc(e.message)}</p>
      </section>
    `;
  }
}

function editMemberForm(m,locations){
  return `
    <section class="panel" id="edit-member-panel" style="padding:20px">
      <h3>✏️ Edit Data Anggota</h3>

      <form id="edit-member-form" style="display:flex;flex-direction:column;gap:9px">

        <input type="hidden" name="id" value="${esc(m.id)}">

        <label>Foto Profil Anggota</label>

        <img
          id="edit-member-photo-preview"
          src="${esc(m.photo_url||'')}"
          alt="Foto profil anggota"
          style="
            width:120px;
            height:120px;
            object-fit:cover;
            border-radius:50%;
            border:2px solid #2563eb;
            display:${m.photo_url?'block':'none'}
          "
        >

        <p id="edit-member-photo-placeholder" class="muted"
          style="display:${m.photo_url?'none':'block'}">
          Belum ada foto profil.
        </p>

        <input
          type="file"
          name="member_photo"
          id="edit-member-photo"
          accept="image/jpeg,image/png,image/webp"
        >

        <small class="muted">JPG, PNG, atau WEBP. Maksimal 2 MB. Kosongkan jika tidak ingin mengganti foto.</small>

        <label>Nomor Anggota</label>
        <input value="${esc(m.member_no||'-')}" disabled>

        <label>Nama Lengkap *</label>
        <input name="full_name" value="${esc(m.full_name||'')}" required>

        <label>Lokasi Latihan *</label>
        <select name="location_id" required>
          ${locations.map(x=>`
            <option value="${esc(x.id)}" ${x.id===m.location_id?'selected':''}>
              ${esc(x.name)}
            </option>
          `).join('')}
        </select>

        <label>Alamat</label>
        <textarea name="address" rows="2">${esc(m.address||'')}</textarea>

        <label>Nomor WhatsApp</label>
        <input name="whatsapp" value="${esc(m.whatsapp||'')}">

        <label>Tanggal Bergabung</label>
        <input type="date" name="join_date" value="${esc(m.join_date||'')}">

        <label>Tingkat Sabuk</label>
        <input name="belt_level" value="${esc(m.belt_level||'')}">

        <label>Status Anggota</label>
        <select name="status">
          <option value="Aktif" ${m.status==='Aktif'?'selected':''}>Aktif</option>
          <option value="Nonaktif" ${m.status==='Nonaktif'?'selected':''}>Nonaktif</option>
        </select>

        <div style="display:flex;gap:8px">
          <button type="submit" id="save-edit-member">Simpan Perubahan</button>
          <button type="button" id="cancel-edit-member" style="background:#64748b">
            Batal
          </button>
        </div>

        <p id="edit-member-message" aria-live="polite"></p>
      </form>
    </section>
  `;
}


/* =========================
   MANAJEMEN AKUN PENGURUS
========================= */

async function manajemenAkunContent(){
  if(!isCentral()){
    return '<section class="panel"><p>Anda tidak memiliki izin.</p></section>';
  }

  try{
    const [locations,res]=await Promise.all([
      getActiveLocations(),
      supabase
        .from('profiles')
        .select('id,username,full_name,role,is_active,is_deleted')
        .in('role',['sekretaris','pelatih','bendahara'])
        .order('full_name')
    ]);

    if(res.error)throw res.error;

    return `
      <section class="panel" style="padding:20px">
        <h3>Tambah Akun Pengurus</h3>
        <p class="muted">Buat akun pengurus dan tetapkan beberapa lokasi.</p>

        ${!locations.length?`
          <p class="error">Tambahkan lokasi terlebih dahulu.</p>
        `:`
          <form id="management-form" style="display:flex;flex-direction:column;gap:10px">
            <label>Foto Profil Pengurus</label>
<input
  type="file"
  name="management_photo"
  id="management-photo"
  accept="image/jpeg,image/png,image/webp"
>

<img
  id="management-photo-preview"
  style="display:none;width:110px;height:110px;object-fit:cover;border-radius:50%;"
  alt="Preview foto pengurus"
>

<label>Nama lengkap *</label>
<input name="full_name" required>

            <label>Username *</label>
            <input name="username" required minlength="3" maxlength="32">

            <label>Password awal *</label>
            <input name="password" type="password" required minlength="8">

            <label>Jabatan *</label>
            <select name="role" required>
              <option value="">Pilih jabatan</option>
              <option value="sekretaris">Sekretaris</option>
              <option value="pelatih">Pelatih</option>
              <option value="bendahara">Bendahara</option>
            </select>

            <label>Lokasi penugasan *</label>
            <div style="padding:12px;border:1px solid #cbd5e1;border-radius:10px">
              ${locations.map(x=>`
                <label style="display:block">
                  <input style="width:auto" type="checkbox" name="location_ids" value="${esc(x.id)}">
                  ${esc(x.name)}
                </label>
              `).join('')}
            </div>

            <button id="save-management">Buat Akun Pengurus</button>
            <p id="management-message"></p>
          </form>
        `}
      </section>

      <section class="panel">
        <h3>Daftar Akun Pengurus</h3>

        ${!(res.data||[]).length?`
          <p>Belum ada akun.</p>
        `:`
          <div style="overflow:auto">
            <table>
              <thead>
                <tr>
                  <th>Nama</th>
                  <th>Username</th>
                  <th>Jabatan</th>
                  <th>Status</th>
                  <th>Tindakan</th>
                </tr>
              </thead>
              <tbody>
                ${res.data.map(a=>`
                  <tr>
                    <td>${esc(a.full_name)}</td>
                    <td>${esc(a.username)}</td>
                    <td>${esc(roleNames[a.role])}</td>
                    <td>
                      ${a.is_deleted
                        ? '<span style="color:#dc2626;font-weight:700">Dihapus permanen</span>'
                        : a.is_active
                          ? '<span style="color:#15803d;font-weight:700">Aktif</span>'
                          : '<span style="color:#b45309;font-weight:700">Nonaktif</span>'}
                    </td>
                    <td>
                      ${!a.is_deleted?`
                        <div style="display:flex;gap:6px;flex-wrap:wrap">
                          ${a.is_active?`
                            <button type="button" data-account-action="deactivate"
                              data-profile-id="${esc(a.id)}"
                              style="background:#d97706">Nonaktifkan</button>
                          `:`
                            <button type="button" data-account-action="activate"
                              data-profile-id="${esc(a.id)}"
                              style="background:#15803d">Aktifkan Kembali</button>
                          `}
                          <button type="button" data-account-action="delete"
                            data-profile-id="${esc(a.id)}"
                            style="background:#dc2626">Hapus Permanen</button>
                        </div>
                      `:'—'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;
  }catch(e){
    return `<section class="panel"><p class="error">${esc(e.message)}</p></section>`;
  }
}
/* =========================
   LOKASI LATIHAN
========================= */


async function lokasiLatihanContent(){
  if(!isCentral()){
    return '<section class="panel"><p>Anda tidak memiliki izin mengelola lokasi.</p></section>';
  }

  const {data,error}=await supabase
    .from('locations')
    .select('id,name,is_active')
    .order('name');

  if(error){
    return `<section class="panel"><p class="error">${esc(error.message)}</p></section>`;
  }

  return `
    <section class="panel" style="padding:20px">
      <h3>Tambah Lokasi Latihan</h3>
      <form id="location-form">
        <label>Nama lokasi *</label>
        <input name="name" required maxlength="150">
        <button id="save-location">Simpan Lokasi</button>
        <p id="location-message"></p>
      </form>
    </section>

    <section class="panel" style="padding:20px">
      <h3>Daftar Lokasi</h3>
      <div style="overflow:auto">
        <table>
          <thead>
            <tr>
              <th>Nama Lokasi</th>
              <th>Status</th>
              <th>Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${(data||[]).map(x=>`
              <tr>
                <td>${esc(x.name)}</td>
                <td>
                  <span class="pill"
                    style="${x.is_active
                      ?'background:#dcfce7;color:#166534'
                      :'background:#fee2e2;color:#991b1b'}">
                    ${x.is_active?'Aktif':'Nonaktif'}
                  </span>
                </td>
                <td>
                  <button type="button"
                    data-toggle-location="${esc(x.id)}"
                    data-active="${x.is_active?'true':'false'}"
                    style="background:${x.is_active?'#dc2626':'#16a34a'}">
                    ${x.is_active?'Nonaktifkan':'Aktifkan'}
                  </button>
                </td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}


/* =========================
   ABSENSI
========================= */

async function absensiContent(){
  if(!canManageMembers()){
    return '<section class="panel"><p>Anda tidak memiliki izin mengelola absensi.</p></section>';
  }

  try{
    const {locations}=await getMemberData();

    return `
      <section class="panel" style="padding:20px">
        <h3>🥋 Absensi Latihan</h3>

        <form id="attendance-load-form" style="display:flex;flex-direction:column;gap:10px">
          <label>Lokasi latihan *</label>
          <select name="location_id" required>
            <option value="">Pilih lokasi</option>
            ${locations.map(x=>`
              <option value="${esc(x.id)}">${esc(x.name)}</option>
            `).join('')}
          </select>

          <label>Tanggal latihan *</label>
          <input type="date" name="meeting_date" value="${today()}" required>

          <label>Nama kegiatan *</label>
          <input name="title" value="Latihan rutin" required>

          <button id="load-attendance">Tampilkan Daftar Anggota</button>
        </form>
      </section>

      <div id="attendance-roster"></div>
    `;
  }catch(e){
    return `<section class="panel"><p class="error">${esc(e.message)}</p></section>`;
  }
}


async function loadAttendanceRoster(locationId,meetingDate,title){
  const target=document.querySelector('#attendance-roster');
  if(!target)return;

  target.innerHTML='<section class="panel">Memuat anggota...</section>';

  try{
    const [mr,meetR]=await Promise.all([
      supabase
        .from('members')
        .select('id,member_no,full_name')
        .eq('location_id',locationId)
        .eq('status','aktif')
        .order('full_name'),

      supabase
        .from('meetings')
        .select('id,status')
        .eq('location_id',locationId)
        .eq('meeting_date',meetingDate)
        .eq('title',title)
        .maybeSingle()
    ]);

    if(mr.error)throw mr.error;
    if(meetR.error)throw meetR.error;

    const members=mr.data||[];
    let records=[];

    if(meetR.data){
      const r=await supabase
        .from('attendance')
        .select('member_id,status,notes')
        .eq('meeting_id',meetR.data.id);

      if(r.error)throw r.error;
      records=r.data||[];
    }

    const map=Object.fromEntries(records.map(x=>[x.member_id,x]));
    const meetingStatus=meetR.data?.status||'latihan';

    if(!members.length){
      target.innerHTML='<section class="panel">Tidak ada anggota aktif di lokasi ini.</section>';
      return;
    }

    target.innerHTML=`
      <section class="panel" style="padding:20px">
        <h3>Daftar Kehadiran</h3>
        <p class="muted">${esc(meetingDate)} · ${esc(title)} · ${members.length} anggota</p>

        <form id="attendance-save-form">
          <input type="hidden" name="location_id" value="${esc(locationId)}">
          <input type="hidden" name="meeting_date" value="${esc(meetingDate)}">
          <input type="hidden" name="title" value="${esc(title)}">

          <label>Status Jadwal</label>
          <select name="meeting_status" id="meeting-status">
            <option value="latihan" ${meetingStatus==='latihan'?'selected':''}>Latihan</option>
            <option value="libur" ${meetingStatus==='libur'?'selected':''}>Libur</option>
          </select>

          <p id="holiday-note" class="muted" style="display:none">
            Jadwal libur. Absensi tidak dicatat dan anggota tidak dikenakan tagihan.
          </p>

          <div id="attendance-rows" style="display:flex;flex-direction:column;gap:10px;margin-top:15px">
            ${members.map((m,i)=>{
              const r=map[m.id];
              const s=r?.status||'hadir';

              return `
                <div class="attendance-row" data-member-id="${esc(m.id)}"
                  style="padding:12px;border:1px solid #dbe2ea;border-radius:10px">

                  <b>${i+1}. ${esc(m.full_name)}</b>
                  <small class="muted" style="display:block">${esc(m.member_no||'-')}</small>

                  <label>Status</label>
                  <select name="status">
                    <option value="hadir" ${s==='hadir'?'selected':''}>Hadir</option>
                    <option value="izin" ${s==='izin'?'selected':''}>Izin</option>
                    <option value="sakit" ${s==='sakit'?'selected':''}>Sakit</option>
                    <option value="alfa" ${s==='alfa'?'selected':''}>Alfa</option>
                  </select>

                  <label>Catatan</label>
                  <input name="notes" value="${esc(r?.notes||'')}">
                </div>
              `;
            }).join('')}
          </div>

          <button id="save-attendance">
            ${meetingStatus==='libur'?'Simpan Hari Libur':'Simpan Absensi'}
          </button>

          <p id="attendance-message" aria-live="polite"></p>
        </form>
      </section>
    `;

    const statusSelect=document.querySelector('#meeting-status');
    const attendanceRows=document.querySelector('#attendance-rows');
    const holidayNote=document.querySelector('#holiday-note');
    const saveButton=document.querySelector('#save-attendance');

    function updateMeetingStatusView(){
      const isHoliday=statusSelect.value==='libur';

      attendanceRows.style.display=isHoliday?'none':'flex';
      holidayNote.style.display=isHoliday?'block':'none';
      saveButton.textContent=isHoliday?'Simpan Hari Libur':'Simpan Absensi';
    }

    statusSelect.addEventListener('change',updateMeetingStatusView);
    updateMeetingStatusView();

    document.querySelector('#attendance-save-form')
      .addEventListener('submit',saveAttendance);

  }catch(e){
    target.innerHTML=`<section class="panel"><p class="error">${esc(e.message)}</p></section>`;
  }
}

async function saveAttendance(e){
  e.preventDefault();

  const form=e.currentTarget;
  const btn=document.querySelector('#save-attendance');
  const msg=document.querySelector('#attendance-message');
  const fd=new FormData(form);

  const loc=fd.get('location_id');
  const date=fd.get('meeting_date');
  const title=String(fd.get('title')||'').trim();
  const meetingStatus=String(fd.get('meeting_status')||'latihan');

  if(!['latihan','libur'].includes(meetingStatus)){
    msg.textContent='Status jadwal tidak valid.';
    return;
  }

  const rows=meetingStatus==='latihan'
    ?[...form.querySelectorAll('.attendance-row')].map(r=>({
        member_id:r.dataset.memberId,
        status:r.querySelector('[name=status]').value,
        notes:r.querySelector('[name=notes]').value.trim()||null
      }))
    :[];

  btn.disabled=true;
  msg.textContent='Menyimpan...';

  try{
    const q=await supabase
      .from('meetings')
      .select('id,status')
      .eq('location_id',loc)
      .eq('meeting_date',date)
      .eq('title',title)
      .maybeSingle();

    if(q.error)throw q.error;

    let meetingId=q.data?.id;
    const currentStatus=q.data?.status;

    if(!meetingId){
      const ins=await supabase
        .from('meetings')
        .insert({
          location_id:loc,
          meeting_date:date,
          title,
          status:meetingStatus,
          created_by:profile.id
        })
        .select('id')
        .single();

      if(ins.error)throw ins.error;
      meetingId=ins.data.id;

    }else if(currentStatus!==meetingStatus){
      const upd=await supabase
        .from('meetings')
        .update({status:meetingStatus})
        .eq('id',meetingId);

      if(upd.error)throw upd.error;
    }

    if(meetingStatus==='libur'){
      await loadAttendanceRoster(loc,date,title);

      const newMsg=document.querySelector('#attendance-message');
      if(newMsg){
        newMsg.textContent='Jadwal libur berhasil disimpan. Tidak ada tagihan latihan.';
      }
      return;
    }

    const saved=await supabase
      .from('attendance')
      .upsert(
        rows.map(r=>({
          ...r,
          meeting_id:meetingId,
          recorded_by:profile.id
        })),
        {onConflict:'meeting_id,member_id'}
      );

    if(saved.error)throw saved.error;

    await loadAttendanceRoster(loc,date,title);

    const newMsg=document.querySelector('#attendance-message');
    if(newMsg){
      newMsg.textContent=`Absensi ${rows.length} anggota berhasil disimpan.`;
    }

  }catch(err){
    msg.textContent='Gagal: '+err.message;
    btn.disabled=false;
  }
}

/* =========================
   JADWAL & AGENDA
========================= */

function formatEventDate(value){
  if(!value)return '-';

  const d=new Date(value);

  if(Number.isNaN(d.getTime()))return '-';

  return d.toLocaleString('id-ID',{
    weekday:'long',
    day:'2-digit',
    month:'long',
    year:'numeric',
    hour:'2-digit',
    minute:'2-digit'
  });
}

function localDateTimeValue(value){
  if(!value)return '';

  const d=new Date(value);

  if(Number.isNaN(d.getTime()))return '';

  const local=new Date(d.getTime()-d.getTimezoneOffset()*60000);

  return local.toISOString().slice(0,16);
}

async function getEventLocations(){
  let locations=await getActiveLocations();

  if(!isCentral()){
    const ids=await getAccessibleLocationIds();
    locations=locations.filter(x=>ids.includes(x.id));
  }

  return locations;
}

function resetEventForm(){
  editingEventId=null;

  const form=document.querySelector('#event-form');
  if(!form)return;

  form.reset();

  const title=document.querySelector('#event-form-title');
  const button=document.querySelector('#save-event');
  const cancel=document.querySelector('#cancel-event-edit');

  if(title)title.textContent='Buat Jadwal / Agenda Baru';
  if(button)button.textContent='Simpan Agenda';
  if(cancel)cancel.style.display='none';

  const dateInput=form.querySelector('[name="starts_at"]');
  if(dateInput){
    const d=new Date();
    d.setMinutes(d.getMinutes()-d.getTimezoneOffset());
    dateInput.value=d.toISOString().slice(0,16);
  }
}

async function jadwalAgendaContent(){
  try{
    const canManage=canManageEvents();
    const locations=await getEventLocations();

    const {data:events,error}=await supabase
      .from('events')
      .select('id,location_id,title,event_type,description,starts_at,responsible_person,created_by,locations(name)')
      .order('starts_at',{ascending:true});

    if(error)throw error;

    const rows=events||[];

    return `
      ${canManage?`
        <section class="panel" style="padding:20px">
          <h3 id="event-form-title">Buat Jadwal / Agenda Baru</h3>
          <p class="muted">Isi informasi kegiatan perguruan di bawah ini.</p>
          ${!isCentral()&&!locations.length?`
            <p class="error">Akun Anda belum memiliki lokasi penugasan.</p>
          `:`
            <form id="event-form" style="display:flex;flex-direction:column;gap:10px">

              <label>Nama kegiatan *</label>
              <input name="title" required maxlength="180"
                placeholder="Contoh: Latihan rutin, ujian kenaikan tingkat">

              <label>Jenis kegiatan</label>
              <select name="event_type">
                <option value="Latihan rutin">Latihan rutin</option>
                <option value="Ujian kenaikan tingkat">Ujian kenaikan tingkat</option>
                <option value="Pertandingan">Pertandingan</option>
                <option value="Kejuaraan">Kejuaraan</option>
                <option value="Rapat">Rapat</option>
                <option value="Bakti sosial">Bakti sosial</option>
                <option value="Kegiatan lainnya">Kegiatan lainnya</option>
              </select>

              <label>Lokasi kegiatan *</label>
              <select name="location_id" required>
                ${isCentral()?`
                  <option value="">Semua lokasi</option>
                `:''}

                ${locations.map(x=>`
                  <option value="${esc(x.id)}">${esc(x.name)}</option>
                `).join('')}
              </select>

              <label>Tanggal dan waktu *</label>
              <input type="datetime-local" name="starts_at" required>

              <label>Penanggung jawab</label>
              <input name="responsible_person" maxlength="150"
                placeholder="Nama penanggung jawab">

              <label>Keterangan kegiatan</label>
              <textarea name="description" rows="4"
                placeholder="Tuliskan informasi atau keterangan kegiatan..."></textarea>

              <button id="save-event" type="submit">Simpan Agenda</button>
              <button id="cancel-event-edit" type="button"
                style="display:none;background:#64748b">Batal Edit</button>

              <p id="event-message" aria-live="polite"></p>
            </form>
          `}
        </section>
      `:''}

      <section class="panel" style="padding:20px">
        <h3>Daftar Jadwal & Agenda</h3>
        <p class="muted">Informasi kegiatan IKSPI KERASAKTI.</p>

        ${!rows.length?`
          <div style="padding:20px;text-align:center">
            <p>Belum ada jadwal atau agenda.</p>
          </div>
        `:`
          <div style="display:flex;flex-direction:column;gap:12px">
            ${rows.map(ev=>`
              <article style="padding:15px;border:1px solid #dbe2ea;border-radius:12px">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  <span class="pill">${esc(ev.event_type||'Kegiatan')}</span>
                  <small class="muted">${esc(ev.locations?.name||(ev.location_id?'Lokasi':'Semua lokasi'))}</small>
                </div>

                <h3 style="margin:10px 0 6px">${esc(ev.title)}</h3>

                <p style="margin:5px 0">
                  <b>🗓️ Waktu:</b> ${esc(formatEventDate(ev.starts_at))}
                </p>

                <p style="margin:5px 0">
                  <b>📍 Lokasi:</b>
                  ${esc(ev.locations?.name||(ev.location_id?'Lokasi latihan':'Semua lokasi'))}
                </p>

                ${ev.responsible_person?`
                  <p style="margin:5px 0">
                    <b>👤 Penanggung jawab:</b> ${esc(ev.responsible_person)}
                  </p>
                `:''}

                ${ev.description?`
                  <p style="margin:10px 0;white-space:pre-wrap">${esc(ev.description)}</p>
                `:''}

                ${canManage?`
                  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                    <button type="button" data-edit-event="${esc(ev.id)}"
                      style="background:#2563eb">Edit</button>
                    <button type="button" data-delete-event="${esc(ev.id)}"
                      style="background:#dc2626">Hapus</button>
                  </div>
                `:''}
              </article>
            `).join('')}
          </div>
        `}
      </section>
    `;
  }catch(e){
    return `
      <section class="panel">
        <h3>Jadwal & Agenda</h3>
        <p class="error">Gagal memuat agenda: ${esc(e.message)}</p>
      </section>
    `;
  }
}

async function pengumumanContent(){
  try{
    const canManage=canManageAnnouncements();
    const locations=await getEventLocations();

    const {data:announcements,error}=await supabase
      .from('announcements')
      .select('id,location_id,title,body,is_priority,published_at,created_by,locations(name),profiles(full_name)')
      .order('published_at',{ascending:false,nullsFirst:false});

    if(error)throw error;

    return `
      ${canManage?`
        <section class="panel" style="padding:20px">
          <h3 id="announcement-form-title">Buat Pengumuman Baru</h3>

          <form id="announcement-form" style="display:flex;flex-direction:column;gap:10px">
            <label>Judul pengumuman *</label>
            <input name="title" required maxlength="180" placeholder="Masukkan judul pengumuman">

            <label>Isi pengumuman *</label>
            <textarea name="body" required rows="5" placeholder="Tuliskan isi pengumuman..."></textarea>

            <label>Tujuan pengumuman</label>
            <select name="location_id">
              ${isCentral()?'<option value="">Semua lokasi</option>':''}
              ${locations.map(x=>`
                <option value="${esc(x.id)}">${esc(x.name)}</option>
              `).join('')}
            </select>

            <label style="display:flex;align-items:center;gap:8px">
              <input type="checkbox" name="is_priority" style="width:auto">
              Tandai sebagai pengumuman penting
            </label>

            <button id="save-announcement" type="submit">Terbitkan Pengumuman</button>

            <button id="cancel-announcement-edit" type="button"
              style="display:none;background:#64748b">Batal Edit</button>

            <p id="announcement-message" aria-live="polite"></p>
          </form>

          ${!isCentral()&&!locations.length?'<p class="error">Akun Anda belum memiliki lokasi penugasan.</p>':''}
        </section>
      `:''}

      <section class="panel" style="padding:20px">
        <h3>Daftar Pengumuman</h3>
        <p class="muted">Informasi resmi IKSPI KERASAKTI.</p>

        ${(announcements||[]).length?`
          <div style="display:flex;flex-direction:column;gap:12px">
            ${(announcements||[]).map(a=>`
              <article style="padding:15px;border:1px solid #dbe2ea;border-radius:12px">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
                  ${a.is_priority
                    ?'<span class="pill" style="background:#fee2e2;color:#991b1b">PENTING</span>'
                    :'<span class="pill">Pengumuman</span>'}

                  <small class="muted">
                    ${esc(a.locations?.name||(a.location_id?'Lokasi latihan':'Semua lokasi'))}
                  </small>
                </div>

                <h3 style="margin:10px 0 6px">${esc(a.title)}</h3>

                <p style="white-space:pre-wrap;margin:8px 0">${esc(a.body)}</p>

                <small class="muted">
                  ${a.published_at?esc(new Date(a.published_at).toLocaleString('id-ID')):'Belum diterbitkan'}
                  ${a.profiles?.full_name?' · Oleh '+esc(a.profiles.full_name):''}
                </small>

                ${canManage?`
                  <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                    <button type="button" data-edit-announcement="${esc(a.id)}" style="background:#2563eb">Edit</button>
                    <button type="button" data-delete-announcement="${esc(a.id)}" style="background:#dc2626">Hapus</button>
                  </div>
                `:''}
              </article>
            `).join('')}
          </div>
        `:'<p>Belum ada pengumuman.</p>'}
      </section>
    `;
  }catch(e){
    return `
      <section class="panel">
        <h3>Pengumuman</h3>
        <p class="error">Gagal memuat pengumuman: ${esc(e.message)}</p>
      </section>
    `;
  }
}

async function prestasiContent(){
  try{
    const canManage=['ketua_ranting','sekretaris','pelatih'].includes(profile?.role);
    const isMine=activeMenu==='Prestasi Saya';

    let memberQuery=supabase
      .from('members')
      .select('id,member_no,full_name')
      .order('full_name');

    if(!canManage){
      if(!profile?.member_id){
        throw new Error('Akun anggota belum terhubung dengan data anggota.');
      }
      memberQuery=memberQuery.eq('id',profile.member_id);
    }

    const {data:members,error:memberError}=await memberQuery;
    if(memberError)throw memberError;

    const memberIds=(members||[]).map(m=>m.id);

    let achievementQuery=supabase
      .from('achievements')
      .select('*')
      .order('event_date',{ascending:false,nullsFirst:false});

    if(isMine || !canManage){
      achievementQuery=achievementQuery.eq('member_id',profile.member_id);
    }

    const {data:achievements,error}=await achievementQuery;
    if(error)throw error;

    const memberMap={};
    (members||[]).forEach(m=>{
      memberMap[m.id]=m;
    });

    const achievementMembers=[...new Set(
      (achievements||[]).map(a=>a.member_id)
    )];

    if(achievementMembers.length){
      const {data:otherMembers,error:otherError}=await supabase
        .from('members')
        .select('id,member_no,full_name')
        .in('id',achievementMembers);

      if(otherError)throw otherError;

      (otherMembers||[]).forEach(m=>{
        memberMap[m.id]=m;
      });
    }

    return `
      ${canManage?`
        <section class="panel" style="padding:20px">
          <h3 id="achievement-form-title">Tambah Prestasi</h3>

          <form id="achievement-form"
            style="display:flex;flex-direction:column;gap:10px">

            <label>Nama Anggota *</label>
            <select name="member_id" required>
              <option value="">Pilih anggota</option>
              ${(members||[]).map(m=>`
                <option value="${esc(m.id)}">
                  ${esc(m.full_name)} (${esc(m.member_no||'-')})
                </option>
              `).join('')}
            </select>

            <label>Nama Kejuaraan / Kegiatan *</label>
            <input name="event_name" required maxlength="180"
              placeholder="Contoh: Kejuaraan Pencak Silat">

            <label>Prestasi yang Diraih</label>
            <input name="achievement"
              placeholder="Contoh: Juara 1 Kelas A">

            <label>Medali</label>
            <select name="medal">
              <option value="">Tidak ada</option>
              <option value="emas">Emas</option>
              <option value="perak">Perak</option>
              <option value="perunggu">Perunggu</option>
            </select>

            <label>Tanggal Kegiatan</label>
            <input type="date" name="event_date">

            <label>Foto Prestasi</label>
            <input type="file" name="photo"
              accept="image/*">

            <label>Sertifikat (PDF atau gambar)</label>
            <input type="file" name="certificate"
              accept="application/pdf,image/*">

            <label>Keterangan</label>
            <textarea name="notes" rows="3"
              placeholder="Keterangan tambahan..."></textarea>

            <button id="save-achievement" type="submit">
              Simpan Prestasi
            </button>

            <button id="cancel-achievement-edit" type="button"
              style="display:none;background:#64748b">
              Batal Edit
            </button>

            <p id="achievement-message" aria-live="polite"></p>
          </form>

          ${!members?.length?
            '<p class="error">Belum ada anggota yang dapat dipilih.</p>':''}
        </section>
      `:''}

      <section class="panel" style="padding:20px">
        <h3>${isMine?'Prestasi Saya':'Daftar Prestasi Anggota'}</h3>
        <p class="muted">Catatan prestasi IKSPI KERASAKTI.</p>

        ${(achievements||[]).length?`
          <div style="display:flex;flex-direction:column;gap:12px">
            ${(achievements||[]).map(a=>{
              const m=memberMap[a.member_id]||{};
              return `
                <article style="padding:15px;border:1px solid #dbe2ea;border-radius:12px">
                  <h3 style="margin:0 0 6px">${esc(a.event_name)}</h3>

                  <p style="margin:5px 0">
                    <strong>Anggota:</strong>
                    ${esc(m.full_name||'Anggota')}
                    ${m.member_no?'('+esc(m.member_no)+')':''}
                  </p>

                  ${a.achievement?`
                    <p style="margin:5px 0">
                      <strong>Prestasi:</strong> ${esc(a.achievement)}
                    </p>
                  `:''}

                  ${a.medal?`
                    <p style="margin:5px 0">
                      <strong>Medali:</strong> ${esc(a.medal)}
                    </p>
                  `:''}

                  ${a.event_date?`
                    <p style="margin:5px 0">
                      <strong>Tanggal:</strong>
                      ${esc(new Date(a.event_date+'T00:00:00').toLocaleDateString('id-ID'))}
                    </p>
                  `:''}

                  ${a.notes?`
                    <p style="white-space:pre-wrap;margin:8px 0">
                      ${esc(a.notes)}
                    </p>
                  `:''}

                  ${a.photo_url?`
                    <p><a href="${esc(a.photo_url)}" target="_blank" rel="noopener">Lihat Foto Prestasi</a></p>
                  `:''}

                  ${a.certificate_url?`
                    <p><a href="${esc(a.certificate_url)}" target="_blank" rel="noopener">Lihat Sertifikat</a></p>
                  `:''}

                  ${canManage?`
                    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
                      <button type="button"
                        data-edit-achievement="${esc(a.id)}"
                        style="background:#2563eb">Edit</button>

                      <button type="button"
                        data-delete-achievement="${esc(a.id)}"
                        style="background:#dc2626">Hapus</button>
                    </div>
                  `:''}
                </article>
              `;
            }).join('')}
          </div>
        `:'<p>Belum ada data prestasi.</p>'}
      </section>
    `;
  }catch(e){
    return `
      <section class="panel">
        <h3>Prestasi</h3>
        <p class="error">Gagal memuat prestasi: ${esc(e.message)}</p>
      </section>
    `;
  }
}


function resetAnnouncementForm(){
  editingAnnouncementId=null;

  const form=document.querySelector('#announcement-form');
  if(!form)return;

  form.reset();

  const title=document.querySelector('#announcement-form-title');
  const button=document.querySelector('#save-announcement');
  const cancel=document.querySelector('#cancel-announcement-edit');

  if(title)title.textContent='Buat Pengumuman Baru';
  if(button)button.textContent='Terbitkan Pengumuman';
  if(cancel)cancel.style.display='none';
}

function bindAnnouncementForms(){
  const form=document.querySelector('#announcement-form');

  if(form){
    document.querySelector('#cancel-announcement-edit')?.addEventListener('click',()=>{
      resetAnnouncementForm();
      const msg=document.querySelector('#announcement-message');
      if(msg)msg.textContent='';
    });

    form.addEventListener('submit',async e=>{
      e.preventDefault();

      const fd=new FormData(form);
      const btn=document.querySelector('#save-announcement');
      const msg=document.querySelector('#announcement-message');

      const title=String(fd.get('title')||'').trim();
      const body=String(fd.get('body')||'').trim();
      const locationId=String(fd.get('location_id')||'').trim();

      if(!title||!body){
        msg.textContent='Judul dan isi pengumuman wajib diisi.';
        return;
      }

      if(!isCentral()&&!locationId){
        msg.textContent='Pilih lokasi pengumuman terlebih dahulu.';
        return;
      }

      const payload={
        title,
        body,
        location_id:locationId||null,
        is_priority:fd.get('is_priority')==='on',
        published_at:new Date().toISOString()
      };

      btn.disabled=true;
      msg.textContent='Menyimpan pengumuman...';

      try{
        let result;

        if(editingAnnouncementId){
          result=await supabase
            .from('announcements')
            .update(payload)
            .eq('id',editingAnnouncementId);
        }else{
          result=await supabase
            .from('announcements')
            .insert({...payload,created_by:profile.id});
        }

        if(result.error)throw result.error;

        editingAnnouncementId=null;
        await dashboardView();

      }catch(err){
        msg.textContent='Gagal menyimpan pengumuman: '+err.message;
        btn.disabled=false;
      }
    });
  }

  document.querySelectorAll('[data-edit-announcement]').forEach(button=>{
    button.addEventListener('click',async()=>{
      try{
        const {data,error}=await supabase
          .from('announcements')
          .select('id,location_id,title,body,is_priority')
          .eq('id',button.dataset.editAnnouncement)
          .single();

        if(error)throw error;

        const editForm=document.querySelector('#announcement-form');

        if(!editForm)throw new Error('Formulir edit tidak tersedia.');

        editingAnnouncementId=data.id;

        editForm.querySelector('[name="title"]').value=data.title||'';
        editForm.querySelector('[name="body"]').value=data.body||'';
        editForm.querySelector('[name="location_id"]').value=data.location_id||'';
        editForm.querySelector('[name="is_priority"]').checked=!!data.is_priority;

        document.querySelector('#announcement-form-title').textContent='Edit Pengumuman';
        document.querySelector('#save-announcement').textContent='Simpan Perubahan';
        document.querySelector('#cancel-announcement-edit').style.display='block';

        editForm.scrollIntoView({behavior:'smooth',block:'start'});

      }catch(err){
        alert('Gagal mengambil pengumuman: '+err.message);
      }
    });
  });

  document.querySelectorAll('[data-delete-announcement]').forEach(button=>{
    button.addEventListener('click',async()=>{
      if(!confirm('Yakin ingin menghapus pengumuman ini?'))return;

      button.disabled=true;

      try{
        const {error}=await supabase
          .from('announcements')
          .delete()
          .eq('id',button.dataset.deleteAnnouncement);

        if(error)throw error;

        await dashboardView();

      }catch(err){
        alert('Gagal menghapus pengumuman: '+err.message);
        button.disabled=false;
      }
    });
  });
              }

function resetAchievementForm(){
  editingAchievementId=null;

  const form=document.querySelector('#achievement-form');
  if(!form)return;

  form.reset();

  document.querySelector('#achievement-form-title').textContent='Tambah Prestasi';
  document.querySelector('#save-achievement').textContent='Simpan Prestasi';
  document.querySelector('#cancel-achievement-edit').style.display='none';
}

async function bindAchievementForms(){
  const form=document.querySelector('#achievement-form');

  if(form){
    document.querySelector('#cancel-achievement-edit')?.addEventListener('click',()=>{
      resetAchievementForm();
      const msg=document.querySelector('#achievement-message');
      if(msg)msg.textContent='';
    });

    form.addEventListener('submit',async e=>{
      e.preventDefault();

      const fd=new FormData(form);
      const btn=document.querySelector('#save-achievement');
      const msg=document.querySelector('#achievement-message');

      const memberId=String(fd.get('member_id')||'');
      const eventName=String(fd.get('event_name')||'').trim();
      const photo=fd.get('photo');
      const certificate=fd.get('certificate');

      if(!memberId||!eventName){
        msg.textContent='Anggota dan nama kegiatan wajib diisi.';
        return;
      }

      const payload={
        member_id:memberId,
        event_name:eventName,
        achievement:String(fd.get('achievement')||'').trim()||null,
        medal:String(fd.get('medal')||'').trim()||null,
        event_date:String(fd.get('event_date')||'')||null,
        notes:String(fd.get('notes')||'').trim()||null
      };

      if(photo?.size>10*1024*1024){
        msg.textContent='Ukuran foto maksimal 10 MB.';
        return;
      }

      if(certificate?.size>10*1024*1024){
        msg.textContent='Ukuran sertifikat maksimal 10 MB.';
        return;
      }

      if(photo?.size&&!photo.type.startsWith('image/')){
        msg.textContent='File foto harus berupa gambar.';
        return;
      }

      if(certificate?.size&&
        !certificate.type.startsWith('image/')&&
        certificate.type!=='application/pdf'){
        msg.textContent='Sertifikat harus berupa PDF atau gambar.';
        return;
      }

      btn.disabled=true;
      msg.textContent='Menyimpan data prestasi...';

      try{
        async function uploadAchievementFile(file,type){
          if(!file?.size)return null;

          const safeName=file.name.replace(/[^a-zA-Z0-9._-]/g,'_');
          const path=`${profile.id}/${Date.now()}-${type}-${safeName}`;

          const {error:uploadError}=await supabase
            .storage
            .from('achievements')
            .upload(path,file,{cacheControl:'3600',upsert:false});

          if(uploadError)throw uploadError;

          const {data}=supabase
            .storage
            .from('achievements')
            .getPublicUrl(path);

          return data.publicUrl;
        }

        if(photo?.size){
          payload.photo_url=await uploadAchievementFile(photo,'photo');
        }

        if(certificate?.size){
          payload.certificate_url=await uploadAchievementFile(certificate,'certificate');
        }

        let result;

        if(editingAchievementId){
          result=await supabase
            .from('achievements')
            .update(payload)
            .eq('id',editingAchievementId);
        }else{
          result=await supabase
            .from('achievements')
            .insert({...payload,created_by:profile.id});
        }

        if(result.error)throw result.error;

        editingAchievementId=null;
        await dashboardView();

      }catch(err){
        msg.textContent='Gagal menyimpan prestasi: '+err.message;
        btn.disabled=false;
      }
    });
  }

  document.querySelectorAll('[data-edit-achievement]').forEach(button=>{
    button.addEventListener('click',async()=>{
      try{
        const {data,error}=await supabase
          .from('achievements')
          .select('*')
          .eq('id',button.dataset.editAchievement)
          .single();

        if(error)throw error;

        const editForm=document.querySelector('#achievement-form');

        if(!editForm)throw new Error('Formulir edit tidak tersedia.');

        editingAchievementId=data.id;

        editForm.querySelector('[name="member_id"]').value=data.member_id||'';
        editForm.querySelector('[name="event_name"]').value=data.event_name||'';
        editForm.querySelector('[name="achievement"]').value=data.achievement||'';
        editForm.querySelector('[name="medal"]').value=data.medal||'';
        editForm.querySelector('[name="event_date"]').value=data.event_date||'';
        editForm.querySelector('[name="notes"]').value=data.notes||'';

        document.querySelector('#achievement-form-title').textContent='Edit Prestasi';
        document.querySelector('#save-achievement').textContent='Simpan Perubahan';
        document.querySelector('#cancel-achievement-edit').style.display='block';

        editForm.scrollIntoView({behavior:'smooth',block:'start'});

      }catch(err){
        alert('Gagal mengambil prestasi: '+err.message);
      }
    });
  });

  document.querySelectorAll('[data-delete-achievement]').forEach(button=>{
    button.addEventListener('click',async()=>{
      if(!confirm('Yakin ingin menghapus data prestasi ini?'))return;

      button.disabled=true;

      try{
        const {error}=await supabase
          .from('achievements')
          .delete()
          .eq('id',button.dataset.deleteAchievement);

        if(error)throw error;

        await dashboardView();

      }catch(err){
        alert('Gagal menghapus prestasi: '+err.message);
        button.disabled=false;
      }
    });
  });
}

  
function bindEventForms(){
  const form=document.querySelector('#event-form');

  if(form){
    const cancel=document.querySelector('#cancel-event-edit');

    cancel?.addEventListener('click',()=>{
      resetEventForm();
      const msg=document.querySelector('#event-message');
      if(msg)msg.textContent='';
    });

    form.addEventListener('submit',async e=>{
      e.preventDefault();

      const fd=new FormData(form);
      const btn=document.querySelector('#save-event');
      const msg=document.querySelector('#event-message');

      const title=String(fd.get('title')||'').trim();
      const locationId=String(fd.get('location_id')||'').trim();
      const startsAt=String(fd.get('starts_at')||'');
      const eventType=String(fd.get('event_type')||'').trim();
      const responsible=String(fd.get('responsible_person')||'').trim();
      const description=String(fd.get('description')||'').trim();

      if(!title||!startsAt){
        msg.textContent='Nama kegiatan dan tanggal wajib diisi.';
        return;
      }

      if(!isCentral()&&!locationId){
        msg.textContent='Pilih lokasi kegiatan terlebih dahulu.';
        return;
      }

      const payload={
        title,
        event_type:eventType||null,
        location_id:locationId||null,
        starts_at:new Date(startsAt).toISOString(),
        responsible_person:responsible||null,
        description:description||null
      };

      btn.disabled=true;
      msg.textContent='Menyimpan agenda...';

      try{
        let result;

        if(editingEventId){
          result=await supabase
            .from('events')
            .update(payload)
            .eq('id',editingEventId);
        }else{
          result=await supabase
            .from('events')
            .insert({
              ...payload,
              created_by:profile.id
            });
        }

        if(result.error)throw result.error;
        editingEventId=null;
        await dashboardView();

      }catch(err){
        msg.textContent='Gagal menyimpan agenda: '+err.message;
        btn.disabled=false;
      }
    });
  }

  document.querySelectorAll('[data-edit-event]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const id=button.dataset.editEvent;

      try{
        const {data,error}=await supabase
          .from('events')
          .select('id,location_id,title,event_type,description,starts_at,responsible_person')
          .eq('id',id)
          .single();

        if(error)throw error;

        const eventForm=document.querySelector('#event-form');

        if(!eventForm){
          alert('Formulir edit tidak tersedia.');
          return;
        }

        editingEventId=id;

        eventForm.querySelector('[name="title"]').value=data.title||'';
        eventForm.querySelector('[name="event_type"]').value=data.event_type||'Kegiatan lainnya';
        eventForm.querySelector('[name="location_id"]').value=data.location_id||'';
        eventForm.querySelector('[name="starts_at"]').value=localDateTimeValue(data.starts_at);
        eventForm.querySelector('[name="responsible_person"]').value=data.responsible_person||'';
        eventForm.querySelector('[name="description"]').value=data.description||'';

        document.querySelector('#event-form-title').textContent='Edit Jadwal / Agenda';
        document.querySelector('#save-event').textContent='Simpan Perubahan';
        document.querySelector('#cancel-event-edit').style.display='block';

        document.querySelector('#event-form').scrollIntoView({
          behavior:'smooth',
          block:'start'
        });

      }catch(err){
        alert('Gagal mengambil data agenda: '+err.message);
      }
    });
  });

  document.querySelectorAll('[data-delete-event]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const id=button.dataset.deleteEvent;

      if(!confirm('Yakin ingin menghapus agenda ini?'))return;

      button.disabled=true;

      try{
        const {error}=await supabase
          .from('events')
          .delete()
          .eq('id',id);

        if(error)throw error;

        await dashboardView();

      }catch(err){
        alert('Gagal menghapus agenda: '+err.message);
        button.disabled=false;
      }
    });
  });
}

/* =========================
   PENGATURAN LOGO
========================= */

function pengaturanContent(){
  if(!canManageLogo()){
    return '<section class="panel"><p>Anda tidak memiliki izin mengubah logo.</p></section>';
  }

  return `
    <section class="panel" style="padding:20px">
      <h3>Pengaturan Logo Aplikasi</h3>

      <div style="width:150px;height:150px;margin:16px auto;border:1px dashed #94a3b8;display:grid;place-items:center">
        <img id="logo-preview" src="${esc(appLogo||'')}"
          style="max-width:100%;max-height:100%;display:${appLogo?'block':'none'}">

        <span id="logo-placeholder" style="display:${appLogo?'none':'block'}">IK</span>
      </div>

      <form id="logo-form">
        <label>Pilih gambar logo</label>
        <input id="logo-file" type="file"
          accept="image/png,image/jpeg,image/webp" required>

        <small>Maksimal 5 MB.</small>
        <button id="save-logo">Simpan Logo</button>
        <p id="logo-message"></p>
      </form>
    </section>
  `;
}

/* =========================
   KAS & KEUANGAN
========================= */


async function loadFinance(locationId){
  const start=monthStart();
  const end=today();

  const duesRes=await supabase
    .from('dues')
    .select('id,meeting_id,member_id,amount,paid_amount,remaining_amount,members!inner(id,full_name,member_no),meetings!inner(id,title,meeting_date,location_id)')
    .eq('meetings.location_id',locationId)
    .gte('meetings.meeting_date',start)
    .lte('meetings.meeting_date',end)
    .order('meeting_id',{ascending:false});

  if(duesRes.error)throw duesRes.error;

  const dues=duesRes.data||[];
  const ids=dues.map(x=>x.id);

  let payments=[];

  if(ids.length){
    const p=await supabase
      .from('payments')
      .select('id,dues_id,amount,method,paid_at,note,receipt_url')
      .in('dues_id',ids)
      .order('paid_at',{ascending:false});

    if(p.error)throw p.error;
    payments=p.data||[];
  }

  const exp=await supabase
    .from('expenses')
    .select('id,title,category,amount,expense_date,payment_method,description,receipt_url')
    .eq('location_id',locationId)
    .gte('expense_date',start)
    .lte('expense_date',end)
    .order('expense_date',{ascending:false});

  if(exp.error)throw exp.error;

  const incomeRes=await supabase
    .from('cash_incomes')
    .select('id,title,category,amount,income_date,payment_method,description,recorded_by')
    .eq('location_id',locationId)
    .gte('income_date',start)
    .lte('income_date',end)
    .order('income_date',{ascending:false});

  if(incomeRes.error)throw incomeRes.error;

  return {
    dues,
    payments,
    expenses:exp.data||[],
    incomes:incomeRes.data||[]
  };
}


async function kasKeuanganContent(){
  if(!['ketua_ranting','bendahara'].includes(profile.role)){
    return '<section class="panel"><p>Akses tidak diizinkan.</p></section>';
  }

  try{
    accessibleLocations=await getAccessibleLocationIds();

    let locations=await getActiveLocations();

    if(!isCentral()){
      locations=locations.filter(x=>accessibleLocations.includes(x.id));
    }

    if(!locations.length){
      return '<section class="panel"><p>Belum ada lokasi penugasan untuk akun ini.</p></section>';
    }

    const chosen=locations.some(x=>x.id===selectedFinanceLocation)
      ?selectedFinanceLocation
      :locations[0].id;

    const finance=await loadFinance(chosen);

    return financeHTML(locations,chosen,finance);

  }catch(e){
    return `
      <section class="panel">
        <h3>Kas & Keuangan</h3>
        <p class="error">${esc(e.message)}</p>
      </section>
    `;
  }
}


async function kasSayaContent(){

  if(profile.role!=='anggota'){
    return `
      <section class="panel">
        <h3>Kas Saya</h3>
        <p>Akses tidak diizinkan.</p>
      </section>
    `;
  }

  if(!profile.member_id){
    return `
      <section class="panel">
        <h3>Kas Saya</h3>
        <p class="error">
          Akun anggota belum terhubung dengan data anggota.
          Silakan hubungi pengurus.
        </p>
      </section>
    `;
  }

  try{

    const {data:dues,error}=await supabase
      .from('dues')
      .select(`
        id,
        amount,
        paid_amount,
        remaining_amount,
        meetings(meeting_date),
        payments(amount,paid_at,method,note)
      `)
      .eq('member_id',profile.member_id)
      .order('created_at',{ascending:false});

    if(error)throw error;

    const records=dues||[];

    const totalTagihan=records.reduce(
      (s,x)=>s+Number(x.amount||0),0
    );

    const totalDibayar=records.reduce(
      (s,x)=>s+Number(x.paid_amount||0),0
    );

    const totalSisa=records.reduce(
      (s,x)=>s+Number(x.remaining_amount||0),0
    );

    const payments=records.flatMap(d=>
      (d.payments||[]).map(p=>({
        ...p,
        meeting_date:d.meetings?.meeting_date||'-'
      }))
    ).sort((a,b)=>
      String(b.paid_at||'').localeCompare(String(a.paid_at||''))
    );

    return `
      <section class="stats">
        <article class="stat">
          <span>Total Tagihan</span>
          <strong>${rupiah(totalTagihan)}</strong>
        </article>
        <article class="stat">
          <span>Total Dibayar</span>
          <strong>${rupiah(totalDibayar)}</strong>
        </article>
        <article class="stat">
          <span>Sisa Tagihan</span>
          <strong>${rupiah(totalSisa)}</strong>
        </article>
      </section>

      <section class="panel">
        <h3>Riwayat Tagihan Saya</h3>
        ${!records.length?'<p>Belum ada tagihan.</p>':`
          <div style="overflow:auto">
            <table>
              <thead>
                <tr>
                  <th>Tanggal Pertemuan</th>
                  <th>Tagihan</th>
                  <th>Dibayar</th>
                  <th>Sisa</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                ${records.map(d=>`
                  <tr>
                    <td>${esc(d.meetings?.meeting_date||'-')}</td>
                    <td>${rupiah(d.amount)}</td>
                    <td>${rupiah(d.paid_amount)}</td>
                    <td>${rupiah(d.remaining_amount)}</td>
                    <td>
                      ${Number(d.remaining_amount)<=0
                        ?'<span class="pill">Lunas</span>'
                        :'<span class="pill">Belum Lunas</span>'}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>

      <section class="panel">
        <h3>Riwayat Pembayaran Saya</h3>
        ${!payments.length?'<p>Belum ada pembayaran.</p>':`
          <div style="overflow:auto">
            <table>
              <thead>
                <tr>
                  <th>Tanggal Bayar</th>
                  <th>Tanggal Pertemuan</th>
                  <th>Nominal</th>
                  <th>Metode</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                ${payments.map(p=>`
                  <tr>
                    <td>${esc(p.paid_at||'-')}</td>
                    <td>${esc(p.meeting_date)}</td>
                    <td>${rupiah(p.amount)}</td>
                    <td>${esc(p.method||'-')}</td>
                    <td>${esc(p.note||'-')}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;

  }catch(err){
    console.error('Gagal membuka Kas Saya:',err);

    return `
      <section class="panel">
        <h3>Kas Saya</h3>
        <p class="error">
          Gagal memuat data kas: ${esc(err.message)}
        </p>
      </section>
    `;
  }
}


function financeHTML(locations,locationId,data){
  const paid=data.payments.reduce((s,x)=>s+Number(x.amount||0),0);
  const income=data.incomes.reduce((s,x)=>s+Number(x.amount||0),0);
  const spent=data.expenses.reduce((s,x)=>s+Number(x.amount||0),0);
  const balance=paid+income-spent;

  const dueOptions=data.dues
    .filter(x=>Number(x.remaining_amount)>0)
    .map(x=>`
      <option value="${esc(x.id)}" data-remaining="${Number(x.remaining_amount)}">
        ${esc(x.members?.full_name||'-')} · ${esc(x.meetings?.meeting_date||'-')} · sisa ${rupiah(x.remaining_amount)}
      </option>
    `).join('');

  const actionButtons=(type,x)=>`
    <button type="button" class="edit-finance"
      data-type="${type}" data-id="${esc(x.id)}">Edit</button>
    <button type="button" class="delete-finance"
      data-type="${type}" data-id="${esc(x.id)}">Hapus</button>
  `;

  return `
    <section class="panel" style="padding:18px">
      <h3>Kas & Keuangan</h3>
      <p class="muted">Periode berjalan: ${esc(monthStart())} sampai ${esc(today())}.</p>
      <label>Lokasi latihan</label>
      <select id="finance-location">
        ${locations.map(x=>`
          <option value="${esc(x.id)}" ${x.id===locationId?'selected':''}>${esc(x.name)}</option>
        `).join('')}
      </select>
    </section>

    <section class="stats">
      <article class="stat"><span>Pembayaran iuran</span><strong>${rupiah(paid)}</strong></article>
      <article class="stat"><span>Kas masuk lainnya</span><strong>${rupiah(income)}</strong></article>
      <article class="stat"><span>Pengeluaran</span><strong>${rupiah(spent)}</strong></article>
      <article class="stat"><span>Saldo kas</span><strong>${rupiah(balance)}</strong></article>
    </section>

    <section class="panel" style="padding:18px">
      <h3>Catat Pembayaran Iuran</h3>
      ${!dueOptions?'<p>Tidak ada tagihan tersisa pada periode ini.</p>':`
        <form id="payment-form" style="display:flex;flex-direction:column;gap:9px">
          <label>Tagihan anggota *</label>
          <select name="dues_id" id="payment-dues" required>
            <option value="">Pilih tagihan</option>
            ${dueOptions}
          </select>
          <label>Nominal pembayaran (Rp) *</label>
          <input name="amount" type="number" min="1" step="1" required>
          <label>Metode pembayaran *</label>
          <select name="method">
            <option value="tunai">Tunai</option>
            <option value="transfer">Transfer bank</option>
            <option value="ewallet">E-wallet</option>
          </select>
          <label>Tanggal pembayaran *</label>
          <input name="paid_at" type="date" value="${today()}" required>
          <label>Catatan</label>
          <input name="note" maxlength="500">
          <button id="save-payment" type="submit">Simpan Pembayaran</button>
          <p id="payment-message" aria-live="polite"></p>
        </form>
      `}
    </section>

    <section class="panel" style="padding:18px">
      <h3>Catat Kas Masuk</h3>
      <form id="income-form" style="display:flex;flex-direction:column;gap:9px">
        <input type="hidden" name="location_id" value="${esc(locationId)}">
        <label>Sumber / Nama Pemasukan *</label>
        <input name="title" required maxlength="180" placeholder="Contoh: Kas latihan">
        <label>Kategori</label>
        <select name="category">
          <option value="kas_latihan">Kas Latihan</option>
          <option value="sumbangan">Sumbangan</option>
          <option value="donasi">Donasi</option>
          <option value="lainnya">Lainnya</option>
        </select>
        <label>Nominal (Rp) *</label>
        <input name="amount" type="number" min="1" step="1" required>
        <label>Tanggal Pemasukan *</label>
        <input name="income_date" type="date" value="${today()}" required>
        <label>Metode Penerimaan</label>
        <select name="payment_method">
          <option value="tunai">Tunai</option>
          <option value="transfer">Transfer Bank</option>
          <option value="ewallet">E-wallet</option>
        </select>
        <label>Keterangan</label>
        <textarea name="description" rows="2" maxlength="1000"></textarea>
        <button id="save-income" type="submit">Simpan Kas Masuk</button>
        <p id="income-message" aria-live="polite"></p>
      </form>
    </section>

    <section class="panel" style="padding:18px">
      <h3>Catat Pengeluaran</h3>
      <form id="expense-form" style="display:flex;flex-direction:column;gap:9px">
        <input type="hidden" name="location_id" value="${esc(locationId)}">
        <label>Nama pengeluaran *</label>
        <input name="title" required maxlength="180">
        <label>Kategori</label>
        <select name="category">
          <option value="operasional">Operasional</option>
          <option value="perlengkapan">Perlengkapan</option>
          <option value="kegiatan">Kegiatan</option>
          <option value="transportasi">Transportasi</option>
          <option value="lainnya">Lainnya</option>
        </select>
        <label>Nominal (Rp) *</label>
        <input name="amount" type="number" min="1" step="1" required>
        <label>Tanggal *</label>
        <input name="expense_date" type="date" value="${today()}" required>
        <label>Metode pembayaran</label>
        <select name="payment_method">
          <option value="tunai">Tunai</option>
          <option value="transfer">Transfer bank</option>
          <option value="ewallet">E-wallet</option>
        </select>
        <label>Keterangan</label>
        <textarea name="description" rows="2"></textarea>
        <button id="save-expense" type="submit">Simpan Pengeluaran</button>
        <p id="expense-message" aria-live="polite"></p>
      </form>
    </section>

    <section class="panel">
      <h3>Tagihan Anggota</h3>
      ${!data.dues.length?'<p>Tidak ada tagihan.</p>':`
        <div style="overflow:auto">
          <table>
            <thead><tr><th>Anggota</th><th>Tanggal</th><th>Tagihan</th><th>Dibayar</th><th>Sisa</th></tr></thead>
            <tbody>
              ${data.dues.map(d=>`
                <tr>
                  <td>${esc(d.members?.full_name||'-')}<small style="display:block">${esc(d.members?.member_no||'')}</small></td>
                  <td>${esc(d.meetings?.meeting_date||'-')}</td>
                  <td>${rupiah(d.amount)}</td>
                  <td>${rupiah(d.paid_amount)}</td>
                  <td>${rupiah(d.remaining_amount)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    <section class="panel">
      <h3>Riwayat Pembayaran</h3>
      ${!data.payments.length?'<p>Belum ada pembayaran.</p>':`
        <div style="overflow:auto">
          <table>
            <thead><tr><th>Tanggal</th><th>Anggota</th><th>Nominal</th><th>Metode</th><th>Catatan</th></tr></thead>
            <tbody>
              ${data.payments.map(p=>{
                const d=data.dues.find(x=>x.id===p.dues_id);
                return `<tr>
                  <td>${esc(p.paid_at||'-')}</td>
                  <td>${esc(d?.members?.full_name||'-')}</td>
                  <td>${rupiah(p.amount)}</td>
                  <td>${esc(p.method||'-')}</td>
                  <td>${esc(p.note||'-')}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    <section class="panel">
      <h3>Riwayat Kas Masuk</h3>
      ${!data.incomes.length?'<p>Belum ada kas masuk lainnya.</p>':`
        <div style="overflow:auto">
          <table>
            <thead>
              <tr><th>Tanggal</th><th>Sumber</th><th>Kategori</th><th>Nominal</th><th>Metode</th><th>Tindakan</th></tr>
            </thead>
            <tbody>
              ${data.incomes.map(x=>`
                <tr>
                  <td>${esc(x.income_date)}</td>
                  <td>${esc(x.title)}</td>
                  <td>${esc(x.category)}</td>
                  <td>${rupiah(x.amount)}</td>
                  <td>${esc(x.payment_method)}</td>
                  <td>${actionButtons('income',x)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>

    <section class="panel">
      <h3>Riwayat Pengeluaran</h3>
      ${!data.expenses.length?'<p>Belum ada pengeluaran.</p>':`
        <div style="overflow:auto">
          <table>
            <thead>
              <tr><th>Tanggal</th><th>Uraian</th><th>Kategori</th><th>Nominal</th><th>Metode</th><th>Tindakan</th></tr>
            </thead>
            <tbody>
              ${data.expenses.map(x=>`
                <tr>
                  <td>${esc(x.expense_date)}</td>
                  <td>${esc(x.title)}</td>
                  <td>${esc(x.category)}</td>
                  <td>${rupiah(x.amount)}</td>
                  <td>${esc(x.payment_method)}</td>
                  <td>${actionButtons('expense',x)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `}
    </section>
  `;
}




async function laporanContent(){

  if(!['ketua_ranting','bendahara'].includes(profile.role)){
    return `
      <section class="panel">
        <h3>Laporan Kas</h3>
        <p>Akses tidak diizinkan.</p>
      </section>
    `;
  }

  try{
    accessibleLocations=await getAccessibleLocationIds();

    let locations=await getActiveLocations();

    if(!isCentral()){
      locations=locations.filter(x=>accessibleLocations.includes(x.id));
    }

    if(!locations.length){
      return '<section class="panel"><p>Belum ada lokasi penugasan.</p></section>';
    }

    const chosen=locations.some(x=>x.id===selectedFinanceLocation)
      ?selectedFinanceLocation
      :locations[0].id;

    const start=monthStart();
    const end=today();

    const finance=await loadFinance(chosen);

    const dues=finance.dues||[];
    const payments=finance.payments||[];
    const incomes=finance.incomes||[];
    const expenses=finance.expenses||[];

    const totalIuran=payments.reduce(
      (s,x)=>s+Number(x.amount||0),0
    );

    const totalPemasukanLain=incomes.reduce(
      (s,x)=>s+Number(x.amount||0),0
    );

    const totalMasuk=totalIuran+totalPemasukanLain;

    const totalKeluar=expenses.reduce(
      (s,x)=>s+Number(x.amount||0),0
    );

    const saldo=totalMasuk-totalKeluar;

    const transaksi=[
      ...payments.map(x=>({
        tanggal:x.paid_at,
        keterangan:'Pembayaran Iuran',
        jenis:'Pemasukan',
        metode:x.method,
        nominal:Number(x.amount||0)
      })),
      ...incomes.map(x=>({
        tanggal:x.income_date,
        keterangan:x.title,
        jenis:'Pemasukan',
        metode:x.payment_method,
        nominal:Number(x.amount||0)
      })),
      ...expenses.map(x=>({
        tanggal:x.expense_date,
        keterangan:x.title,
        jenis:'Pengeluaran',
        metode:x.payment_method,
        nominal:Number(x.amount||0)
      }))
    ].sort((a,b)=>
      String(b.tanggal||'').localeCompare(String(a.tanggal||''))
    );

    return `
      <section class="panel">
        <h3>Laporan Kas</h3>
        <p class="muted">
          Periode ${esc(start)} sampai ${esc(end)}
        </p>

        <label>Lokasi Latihan</label>
        <select id="report-location">
          ${locations.map(x=>`
            <option value="${esc(x.id)}"
              ${x.id===chosen?'selected':''}>
              ${esc(x.name)}
            </option>
          `).join('')}
        </select>
      </section>

      <section class="stats">
        <article class="stat">
          <span>Total Pemasukan</span>
          <strong>${rupiah(totalMasuk)}</strong>
        </article>

        <article class="stat">
          <span>Pembayaran Iuran</span>
          <strong>${rupiah(totalIuran)}</strong>
        </article>

        <article class="stat">
          <span>Kas Masuk Lainnya</span>
          <strong>${rupiah(totalPemasukanLain)}</strong>
        </article>

        <article class="stat">
          <span>Total Pengeluaran</span>
          <strong>${rupiah(totalKeluar)}</strong>
        </article>

        <article class="stat">
          <span>Saldo Akhir</span>
          <strong>${rupiah(saldo)}</strong>
        </article>
      </section>

      <section class="panel">
        <h3>Rekap Tagihan Anggota</h3>
        <p>Total tagihan: <b>${rupiah(dues.reduce((s,x)=>s+Number(x.amount||0),0))}</b></p>
        <p>Total dibayar: <b>${rupiah(dues.reduce((s,x)=>s+Number(x.paid_amount||0),0))}</b></p>
        <p>Sisa tagihan: <b>${rupiah(dues.reduce((s,x)=>s+Number(x.remaining_amount||0),0))}</b></p>
      </section>

      <section class="panel">
        <h3>Rincian Transaksi</h3>

        <button type="button" id="print-cash-report">
          Cetak Laporan
        </button>

        ${!transaksi.length?'<p>Belum ada transaksi pada periode ini.</p>':`
          <div style="overflow:auto">
            <table>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Keterangan</th>
                  <th>Jenis</th>
                  <th>Metode</th>
                  <th>Nominal</th>
                </tr>
              </thead>
              <tbody>
                ${transaksi.map(x=>`
                  <tr>
                    <td>${esc(x.tanggal||'-')}</td>
                    <td>${esc(x.keterangan||'-')}</td>
                    <td>${esc(x.jenis)}</td>
                    <td>${esc(x.metode||'-')}</td>
                    <td>${rupiah(x.nominal)}</td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;

  }catch(err){
    console.error('Laporan kas:',err);

    return `
      <section class="panel">
        <h3>Laporan Kas</h3>
        <p class="error">${esc(err.message)}</p>
      </section>
    `;
  }
}


/* =========================
   DASHBOARD UTAMA
========================= */

async function dashboardView(){
  const result=await getProfile();

  if(result?.profileError){
    await supabase.auth.signOut();
    profile=null;
    return loginView('Gagal membaca profil: '+result.profileError);
  }

  profile=result;

  const roleMenu=menus[profile.role]||['Dashboard'];

  if(!roleMenu.includes(activeMenu)){
    activeMenu='Dashboard';
  }

  let stats={
    members:'—',
    locations:'—',
    meetings:'—',
    dues:'—'
  };

  try{
    const ids=await getAccessibleLocationIds();

    if(isCentral()){
      [
        stats.members,
        stats.locations,
        stats.meetings
      ]=await Promise.all([
        countRows('members',q=>q.eq('status','aktif')),
        countRows('locations',q=>q.eq('is_active',true)),
        countRows('meetings')
      ]);

    }else if(ids.length){
      [
        stats.members,
        stats.locations,
        stats.meetings
      ]=await Promise.all([
        countRows('members',q=>q.eq('status','aktif').in('location_id',ids)),
        countRows('locations',q=>q.in('id',ids)),
        countRows('meetings',q=>q.in('location_id',ids))
      ]);
    }

    if(profile.role==='ketua_ranting'||profile.role==='bendahara'){
      let q=supabase
        .from('dues')
        .select('id,remaining_amount,meetings!inner(location_id)',{
          count:'exact',
          head:true
        })
        .gt('remaining_amount',0);

      if(!isCentral()&&ids.length){
        q=q.in('meetings.location_id',ids);
      }

      const r=await q;

      stats.dues=r.error
        ?'—'
        :(r.count??0).toLocaleString('id-ID');

    }else{
      stats.dues='—';
    }

  }catch(e){
    console.warn('Dashboard stats:',e);
  }

  let content='';

  if(activeMenu==='Dashboard'){
    content=`
      <section class="stats">
        <article class="stat">
          <span>Anggota aktif</span>
          <strong>${stats.members}</strong>
          <small>Data anggota</small>
        </article>

        <article class="stat">
          <span>Lokasi latihan</span>
          <strong>${stats.locations}</strong>
          <small>Lokasi dalam akses</small>
        </article>

        <article class="stat">
          <span>Pertemuan tercatat</span>
          <strong>${stats.meetings}</strong>
          <small>Riwayat latihan</small>
        </article>

        <article class="stat">
          <span>Tagihan belum lunas</span>
          <strong>${stats.dues}</strong>
          <small>Tagihan anggota</small>
        </article>
      </section>

      <section class="panel">
        <h3>Akses dan keamanan</h3>
        <p>Menu disesuaikan dengan jabatan akun. Pembatasan data tetap harus diterapkan melalui kebijakan RLS Supabase.</p>
        <p class="muted">
          Lokasi akun:
          <b>${esc(profile.locations?.name||(isCentral()?'Seluruh lokasi':'Lokasi penugasan'))}</b>
        </p>
      </section>
    `;

  }else if(activeMenu==='Data Anggota'){
    content=await dataAnggotaContent();

  }else if(activeMenu==='Manajemen Akun Pengurus'){
    content=await manajemenAkunContent();

  }else if(activeMenu==='Lokasi Latihan'){
    content=await lokasiLatihanContent();

  }else if(activeMenu==='Absensi'){
    content=await absensiContent();

  }else if(activeMenu==='Absensi Saya'){
    content=await absensiSayaContent();

  }else if(activeMenu==='Kas & Keuangan'){
    content=await kasKeuanganContent();

  }else if(activeMenu==='Laporan'){
    content=await laporanContent();

  }else if(activeMenu==='Kas Saya'){
  try{
    content=await kasSayaContent();
  }catch(err){
    console.error('ERROR MENU KAS SAYA:',err);

    content=`
      <section class="panel">
        <h3>Kas Saya</h3>
        <p class="error">
          Menu Kas Saya gagal dibuka.
        </p>
        <p>${esc(err.message||String(err))}</p>
      </section>
    `;
  }
  
  }else if(activeMenu==='Profil Saya'){
   content=await profilSayaContent();
   console.log('MENU PROFIL SAYA TERPANGGIL');

  }else if(activeMenu==='Jadwal & Agenda'){
    content=await jadwalAgendaContent();
    
  }else if(activeMenu==='Pengumuman'){
    content=await pengumumanContent();
    
  }else if(activeMenu==='Prestasi'){
  content=await prestasiContent();

  }else if(activeMenu==='Prestasi Saya'){
  content=await prestasiContent();
    
  }else if(activeMenu==='Galeri'){
    content=await galeriContent();
    
  }else if(activeMenu==='Pengaturan'){
    content=pengaturanContent();

  }else{
    content=`
      <section class="panel">
        <h3>${esc(activeMenu)}</h3>
        <p>Modul ini belum diaktifkan.</p>
        <p class="muted">
          ${esc(profile.username)} · ${esc(roleNames[profile.role]||profile.role)}
        </p>
      </section>
    `;
  }

  app.innerHTML=`
    <div class="layout">
      <aside class="sidebar">
        <div class="brand">
          ${logoHTML('crest small')}
          <div>
            <b>IKSPI</b>
            <span>KERASAKTI</span>
            <span>MANGUNJAYA</span>
          </div>
        </div>

        <div class="nav-label">MENU UTAMA</div>

        <nav>
          ${roleMenu.map(m=>`
            <button class="nav-item ${m===activeMenu?'selected':''}"
              data-menu="${esc(m)}">
              ${esc(m)}
            </button>
          `).join('')}
        </nav>

        <button id="logout" class="logout">Keluar akun</button>
      </aside>

      <main class="main">
        <header class="topbar">
          <div>
            <div class="overline">SISTEM MANAJEMEN PERGURUAN</div>
            <h1>${esc(activeMenu)}</h1>
          </div>

          <div class="user-chip">
  <div class="avatar">
    ${
      profile.photo_url
        ? `<img src="${esc(profile.photo_url)}" alt="Foto profil" class="avatar-image">`
        : esc((profile.full_name || 'I').slice(0,1).toUpperCase())
    }
  </div>

            <div>
              <b>${esc(profile.full_name||profile.username)}</b>
              <small>${esc(roleNames[profile.role]||profile.role)}</small>
            </div>
          </div>
        </header>

        <section class="welcome">
          <div>
            <span class="pill">${esc(roleNames[profile.role]||profile.role)}</span>
            <h2>Selamat datang, ${esc(profile.full_name||profile.username)}!</h2>
            <p>Diatas Langit Masih Ada Langit.</p>
          </div>

          <div class="welcome-mark">🥋</div>
        </section>

        ${content}

        <footer>IKSPI KERASAKTI MANGUNJAYA· Sistem Manajemen Perguruan</footer>
      </main>
    </div>
  `;

  document.querySelectorAll('[data-menu]').forEach(b=>{
    b.addEventListener('click',()=>{
      activeMenu=b.dataset.menu;
      dashboardView();
    });
  });

  document.querySelector('#logout')?.addEventListener('click',async()=>{
    await supabase.auth.signOut();
    profile=null;
    activeMenu='Dashboard';
    loginView();
  });

  
  // FILTER LOKASI LAPORAN KAS
  document.querySelector('#report-location')?.addEventListener('change',async e=>{
    selectedFinanceLocation=e.target.value;
    await dashboardView();
  });

  // CETAK LAPORAN KAS
  document.querySelector('#print-cash-report')?.addEventListener('click',()=>{
    window.print();
  });

  bindForms();
}

/* =========================
   MODUL GALERI
========================= */

async function galeriContent(){
  const {data,error}=await supabase
    .from('gallery')
    .select(`
      *,
      locations(name)
    `)
    .order('created_at',{ascending:false});

  if(error){
    console.error('Galeri:',error);
    return `
      <section class="panel">
        <h3>Galeri</h3>
        <p>Gagal memuat galeri: ${esc(error.message)}</p>
      </section>
    `;
  }

  const canModerate=
    profile.role==='ketua_ranting' ||
    profile.role==='sekretaris';

  const media=(data||[]).filter(item=>
    item.approval_status==='disetujui' ||
    canModerate
  );

  return `
    <section class="panel">
      <h3>Galeri IKSPI KERASAKTI</h3>
      <p>Bagikan foto dan video kegiatan latihan perguruan.</p>

      <form id="galleryForm" class="form-grid">
        <label>Judul unggahan</label>
        <input name="title" required
          placeholder="Contoh: Latihan rutin">

        <label>Lokasi latihan</label>
        <select name="location_id" required>
          <option value="">Pilih lokasi</option>
          ${(await getEventLocations()).map(loc=>`
            <option value="${esc(loc.id)}">
              ${esc(loc.name)}
            </option>
          `).join('')}
        </select>

        <label>Kategori</label>
        <input name="category"
          placeholder="Contoh: Latihan, Ujian, Kegiatan">

        <label>Deskripsi</label>
        <textarea name="description"
          placeholder="Keterangan foto atau video"></textarea>

        <label>Foto atau video</label>
        <input type="file" name="media"
          accept="image/*,video/*" required>

        <button type="submit">Unggah ke Galeri</button>
      </form>
    </section>

    <section class="panel">
      <h3>Dokumentasi Kegiatan</h3>

      ${media.length?`
        <div class="gallery-grid">
          ${media.map(item=>`
            <article class="gallery-card">
              ${item.media_type==='foto'?`
                <img src="${esc(item.media_url)}"
                  alt="${esc(item.title)}">
              `:`
                <video controls preload="metadata">
                  <source src="${esc(item.media_url)}">
                </video>
              `}

              <div class="gallery-info">
                <b>${esc(item.title)}</b>
                <p>${esc(item.locations?.name||'Lokasi tidak tersedia')}</p>
                <p>${esc(item.description||'')}</p>

                <small>Status:
                  ${esc(item.approval_status)}
                </small>

                ${canModerate&&item.approval_status==='menunggu'?`
                  <div class="gallery-actions">
                    <button type="button"
                      data-gallery-approve="${esc(item.id)}">
                      Setujui
                    </button>

                    <button type="button"
                      data-gallery-reject="${esc(item.id)}">
                      Tolak
                    </button>
                  </div>
                `:''}
              </div>
            </article>
          `).join('')}
        </div>
      `:`
        <p>Belum ada dokumentasi yang ditampilkan.</p>
      `}
    </section>
  `;
}
/* =========================
   FORM UTAMA
========================= */


function bindForms(){

  document.querySelectorAll('[data-member-account-action]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const action=button.dataset.memberAccountAction;
      const profileId=button.dataset.profileId;

      const prompts={
        deactivate:'Nonaktifkan akun anggota ini?',
        activate:'Aktifkan kembali akun anggota ini?',
        delete:'Hapus permanen akun login anggota ini?'
      };

      if(!prompts[action]||!profileId)return;
      if(!confirm(prompts[action]))return;

      button.disabled=true;

      try{
        const {data,error}=await supabase.functions.invoke(
          'manage-member-account',
          {body:{profile_id:profileId,action}}
        );

        if(error)throw error;
        if(data?.error)throw new Error(data.error);
        if(data?.success!==true)throw new Error('Perubahan tidak berhasil.');

        alert(data.message||'Berhasil.');
        await dashboardView();

      }catch(err){
        alert('Gagal: '+err.message);
        button.disabled=false;
      }
    });
  });


document.querySelectorAll('[data-edit-member]').forEach(button=>{
  button.addEventListener('click',async()=>{
    if(!canEditMembers())return;

    const memberId=button.dataset.editMember;
    button.disabled=true;

    try{
      const {members,locations}=await getMemberData();
      const member=members.find(m=>m.id===memberId);

      if(!member)throw new Error('Data anggota tidak ditemukan.');

      document.querySelector('#edit-member-panel')?.remove();

      const list=document.querySelector('#member-list-panel');
      if(!list)throw new Error('Panel daftar anggota tidak ditemukan.');

      list.insertAdjacentHTML(
        'beforebegin',
        editMemberForm(member,locations)
      );

      const editForm=document.querySelector('#edit-member-form');
      const photoInput=document.querySelector('#edit-member-photo');
      const photoPreview=document.querySelector('#edit-member-photo-preview');
      const photoPlaceholder=document.querySelector('#edit-member-photo-placeholder');

      photoInput?.addEventListener('change',()=>{
        const file=photoInput.files?.[0];

        if(!file)return;

        if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
          alert('Format foto harus JPG, PNG, atau WEBP.');
          photoInput.value='';
          return;
        }

        if(file.size>2*1024*1024){
          alert('Ukuran foto maksimal 2 MB.');
          photoInput.value='';
          return;
        }

        photoPreview.src=URL.createObjectURL(file);
        photoPreview.style.display='block';

        if(photoPlaceholder){
          photoPlaceholder.style.display='none';
        }
      });

      editForm?.addEventListener('submit',async e=>{
        e.preventDefault();

        if(!canEditMembers()){
          alert('Anda tidak memiliki izin mengedit anggota.');
          return;
        }

        const fd=new FormData(editForm);
        const saveButton=document.querySelector('#save-edit-member');
        const message=document.querySelector('#edit-member-message');

        const data={
          full_name:String(fd.get('full_name')||'').trim(),
          location_id:String(fd.get('location_id')||''),
          address:String(fd.get('address')||'').trim(),
          whatsapp:String(fd.get('whatsapp')||'').trim(),
          join_date:fd.get('join_date')||null,
          belt_level:String(fd.get('belt_level')||'').trim(),
          status:String(fd.get('status')||'')
        };

        if(!data.full_name||!data.location_id){
          message.textContent='Nama dan lokasi wajib diisi.';
          return;
        }

        saveButton.disabled=true;
        message.textContent='Menyimpan perubahan...';

        try{
          const photoFile=fd.get('member_photo');

          if(photoFile instanceof File && photoFile.size>0){
            if(photoFile.size>2*1024*1024){
              throw new Error('Ukuran foto maksimal 2 MB.');
            }

            const extensions={
              'image/jpeg':'jpg',
              'image/png':'png',
              'image/webp':'webp'
            };

            if(!extensions[photoFile.type]){
              throw new Error('Format foto harus JPG, PNG, atau WEBP.');
            }

            message.textContent='Mengunggah foto profil...';

            const photoPath=
              `members/${crypto.randomUUID()}.${extensions[photoFile.type]}`;

            const {error:uploadError}=await supabase.storage
              .from('member-photos')
              .upload(photoPath,photoFile,{
                contentType:photoFile.type,
                cacheControl:'3600',
                upsert:false
              });

            if(uploadError)throw uploadError;

            const {data:publicData}=supabase.storage
              .from('member-photos')
              .getPublicUrl(photoPath);

            data.photo_url=publicData.publicUrl;
          }

          message.textContent='Menyimpan data anggota...';

          const {error}=await supabase
            .from('members')
            .update(data)
            .eq('id',fd.get('id'));

          if(error)throw error;

          alert('Data anggota berhasil diperbarui.');
          await dashboardView();

        }catch(err){
          message.textContent='Gagal menyimpan: '+err.message;
          saveButton.disabled=false;
        }
      });

      document.querySelector('#cancel-edit-member')?.addEventListener('click',()=>{
        document.querySelector('#edit-member-panel')?.remove();
      });

      document.querySelector('#edit-member-panel')
        ?.scrollIntoView({behavior:'smooth',block:'start'});

    }catch(err){
      alert('Gagal membuka formulir: '+err.message);
    }finally{
      button.disabled=false;
    }
  });
});

  const attendanceLoad=document.querySelector('#attendance-load-form');

  attendanceLoad?.addEventListener('submit',async e=>{
    e.preventDefault();

    const fd=new FormData(attendanceLoad);
    const b=document.querySelector('#load-attendance');

    b.disabled=true;

    await loadAttendanceRoster(
      fd.get('location_id'),
      fd.get('meeting_date'),
      String(fd.get('title')||'').trim()
    );

    b.disabled=false;
  });

  const memberForm=document.querySelector('#member-form');
  
const memberPhotoInput=document.querySelector('#member-photo');
const memberPhotoPreview=document.querySelector('#member-photo-preview');

if(memberPhotoInput&&memberPhotoPreview){
  memberPhotoInput.addEventListener('change',()=>{
    const file=memberPhotoInput.files[0];

    if(!file){
      memberPhotoPreview.style.display='none';
      memberPhotoPreview.removeAttribute('src');
      return;
    }

    if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
      alert('Format foto harus JPG, PNG, atau WEBP.');
      memberPhotoInput.value='';
      memberPhotoPreview.style.display='none';
      return;
    }

    if(file.size>2*1024*1024){
      alert('Ukuran foto maksimal 2 MB.');
      memberPhotoInput.value='';
      memberPhotoPreview.style.display='none';
      return;
    }

    memberPhotoPreview.src=URL.createObjectURL(file);
    memberPhotoPreview.style.display='block';
  });
}
  

  if(memberForm){
    const n=document.querySelector('#member-full-name');
    const u=document.querySelector('#member-username');

    n.addEventListener('input',()=>{
      if(!u.dataset.edited){
        u.value=usernameFromName(n.value);
      }
    });

    u.addEventListener('input',()=>{
      u.dataset.edited='true';
    });

    
memberForm.addEventListener('submit',async e=>{
  e.preventDefault();

  const fd=new FormData(memberForm);
  const b=document.querySelector('#save-member');
  const m=document.querySelector('#member-message');

  const data={
    full_name:String(fd.get('full_name')||'').trim(),
    username:String(fd.get('username')||'').trim().toLowerCase(),
    password:String(fd.get('password')||''),
    location_id:String(fd.get('location_id')||''),
    address:String(fd.get('address')||'').trim(),
    whatsapp:String(fd.get('whatsapp')||'').trim(),
    join_date:String(fd.get('join_date')||''),
    belt_level:String(fd.get('belt_level')||'').trim()
  };

  if(data.password.length<8){
    m.textContent='Password minimal 8 karakter.';
    return;
  }

  b.disabled=true;
  m.textContent='Menyiapkan pendaftaran...';

  try{
    const photoFile=fd.get('member_photo');

    if(photoFile instanceof File && photoFile.size>0){
      if(photoFile.size>2*1024*1024){
        throw new Error('Ukuran foto maksimal 2 MB.');
      }

      if(!['image/jpeg','image/png','image/webp'].includes(photoFile.type)){
        throw new Error('Format foto harus JPG, PNG, atau WEBP.');
      }

      data.photo_base64=await new Promise((resolve,reject)=>{
        const reader=new FileReader();

        reader.onload=()=>{
          resolve(String(reader.result).split(',')[1]);
        };

        reader.onerror=()=>{
          reject(new Error('Gagal membaca foto.'));
        };

        reader.readAsDataURL(photoFile);
      });

      data.photo_mime=photoFile.type;
    }

    m.textContent='Mengunggah foto dan membuat akun anggota...';

    const r=await createMemberAccount(data);

    if(!r?.success){
      throw new Error(r?.error||'Pendaftaran anggota gagal.');
    }

    m.textContent=`Berhasil. No anggota: ${r.member_no}; username: ${r.username}.`;

    await dashboardView();

  }catch(err){
    m.textContent='Gagal: '+err.message;
    b.disabled=false;
  }
});

  }

  const management=document.querySelector('#management-form');
  const managementPhoto=document.querySelector('#management-photo');
const managementPreview=document.querySelector('#management-photo-preview');

managementPhoto?.addEventListener('change',()=>{
  const file=managementPhoto.files?.[0];

  if(!file){
    managementPreview.style.display='none';
    managementPreview.removeAttribute('src');
    return;
  }

  if(!['image/jpeg','image/png','image/webp'].includes(file.type)){
    alert('Format foto harus JPG, PNG, atau WEBP.');
    managementPhoto.value='';
    managementPreview.style.display='none';
    return;
  }

  if(file.size>2*1024*1024){
    alert('Ukuran foto maksimal 2 MB.');
    managementPhoto.value='';
    managementPreview.style.display='none';
    return;
  }

  managementPreview.src=URL.createObjectURL(file);
  managementPreview.style.display='block';
});

  
management?.addEventListener('submit', async e => {
  e.preventDefault();

  const fd = new FormData(management);
  const b = document.querySelector('#save-management');
  const m = document.querySelector('#management-message');

  const location_ids = fd.getAll('location_ids');

  const data = {
    full_name: String(fd.get('full_name') || '').trim(),
    username: String(fd.get('username') || '').trim().toLowerCase(),
    password: String(fd.get('password') || ''),
    role: String(fd.get('role') || ''),
    location_ids,
    photo_base64: null,
    photo_mime: null
  };

  if (data.password.length < 8 || !location_ids.length) {
    m.textContent = 'Password minimal 8 karakter dan pilih lokasi.';
    return;
  }

  b.disabled = true;

  try {
    const photoFile = fd.get('management_photo');

    if (photoFile instanceof File && photoFile.size > 0) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(photoFile.type)) {
        throw new Error('Format foto harus JPG, PNG, atau WEBP.');
      }

      if (photoFile.size > 2 * 1024 * 1024) {
        throw new Error('Ukuran foto maksimal 2 MB.');
      }

      data.photo_mime = photoFile.type;

      const dataUrl = await new Promise((resolve, reject) => {
  const reader = new FileReader();

  reader.onload = () => resolve(reader.result);
  reader.onerror = () => reject(
    new Error('Gagal membaca file foto. Silakan pilih foto lain.')
  );

  reader.readAsDataURL(photoFile);
});

data.photo_base64 = String(dataUrl).split(',')[1];
    }

    m.textContent = 'Membuat akun pengurus...';

    const r = await createManagementAccount(data);

    if (!r?.success) {
      throw new Error(r?.error || 'Pembuatan akun gagal.');
    }

    m.textContent = 'Akun berhasil dibuat: ' + (r.username || data.username);

    await dashboardView();

  } catch (err) {
    m.textContent = 'Gagal: ' + err.message;
    b.disabled = false;
  }
});


  document.querySelectorAll('[data-account-action]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const action=button.dataset.accountAction;
      const profileId=button.dataset.profileId;

      const prompts={
        deactivate:'Nonaktifkan akun ini? Pengurus tidak dapat login sampai akun diaktifkan kembali.',
        activate:'Aktifkan kembali akun ini agar pengurus dapat login?',
        delete:'HAPUS PERMANEN akun login ini? Akun tidak dapat diaktifkan kembali. Profil dan seluruh riwayat kegiatan tetap disimpan.'
      };

      if(!prompts[action]||!profileId)return;
      if(!confirm(prompts[action]))return;

      button.disabled=true;
      const originalText=button.textContent;
      button.textContent='Memproses...';

      try{
        const {data,error}=await supabase.functions.invoke(
          'manage-management-account',
          {body:{profile_id:profileId,action}}
        );

        
if (error) {
  let message = error.message || 'Gagal mengelola akun.';

  if (error.context instanceof Response) {
    const status = error.context.status;
    const raw = await error.context.clone().text();

    try {
      const detail = JSON.parse(raw);
      message = detail.message || detail.error || raw;
    } catch {
      if (raw) message = raw;
    }

    message += ' (HTTP ' + status + ')';
  }

  throw new Error(message);
}


        if(data?.error)throw new Error(data.error);
        if(data?.success!==true)throw new Error('Server tidak mengonfirmasi perubahan akun.');

        alert(data.message||'Perubahan akun berhasil disimpan.');
        await dashboardView();

      }catch(err){
        alert('Gagal: '+err.message);
        button.disabled=false;
        button.textContent=originalText;
      }
    });
  });

  const location=document.querySelector('#location-form');

  location?.addEventListener('submit',async e=>{
    e.preventDefault();

    const fd=new FormData(location);
    const b=document.querySelector('#save-location');
    const m=document.querySelector('#location-message');

    b.disabled=true;

    try{
      const r=await supabase
        .from('locations')
        .insert({
          name:String(fd.get('name')||'').trim(),
          is_active:true
        });

      if(r.error)throw r.error;

      m.textContent='Lokasi berhasil ditambahkan.';

      await dashboardView();

    }catch(err){
      m.textContent='Gagal: '+err.message;
      b.disabled=false;
    }
  });

  const logoForm=document.querySelector('#logo-form');

  if(logoForm){
    const file=document.querySelector('#logo-file');
    const preview=document.querySelector('#logo-preview');
    const placeholder=document.querySelector('#logo-placeholder');
    const msg=document.querySelector('#logo-message');
    const btn=document.querySelector('#save-logo');

    file.addEventListener('change',()=>{
      const f=file.files?.[0];

      if(!f)return;

      if(!['image/png','image/jpeg','image/webp'].includes(f.type)||f.size>5*1024*1024){
        msg.textContent='Pilih PNG/JPG/WEBP maksimal 5 MB.';
        file.value='';
        return;
      }

      preview.src=URL.createObjectURL(f);
      preview.style.display='block';
      placeholder.style.display='none';
    });

    logoForm.addEventListener('submit',async e=>{
      e.preventDefault();

      const f=file.files?.[0];

      if(!f){
        msg.textContent='Pilih logo terlebih dahulu.';
        return;
      }

      btn.disabled=true;

      try{
        appLogo=await uploadAppLogo(f);
        await dashboardView();

      }catch(err){
        msg.textContent='Gagal: '+err.message;
        btn.disabled=false;
      }
    });
  }

  const financeLocation=document.querySelector('#finance-location');

  financeLocation?.addEventListener('change',()=>{
    selectedFinanceLocation=financeLocation.value;
    dashboardView();
  });

  bindFinanceForms();
  bindEventForms();
  bindAnnouncementForms();
  bindAchievementForms();
  
  document.querySelectorAll('[data-member-account-action]').forEach(button=>{
    button.addEventListener('click',async()=>{
      const action=button.dataset.memberAccountAction;
      const profileId=button.dataset.profileId;

      const prompts={
        deactivate:'Nonaktifkan akun anggota ini? Anggota tidak bisa login, tetapi riwayat tetap tersimpan.',
        activate:'Aktifkan kembali akun anggota ini?',
        delete:'Hapus permanen akun login anggota ini? Akun tidak bisa digunakan kembali. Riwayat organisasi tetap disimpan.'
      };

      if(!prompts[action]||!profileId)return;
      if(!confirm(prompts[action]))return;

      button.disabled=true;
      const originalText=button.textContent;
      button.textContent='Memproses...';

      try{
        const {data,error}=await supabase.functions.invoke(
          'manage-member-account',
          {body:{profile_id:profileId,action}}
        );

        if(error){
          let message=error.message||'Gagal mengelola akun anggota.';

          if(error.context instanceof Response){
            const detail=await error.context.clone().json().catch(()=>null);
            if(detail?.error)message=detail.error;
          }

          throw new Error(message);
        }

        if(data?.error)throw new Error(data.error);
        if(data?.success!==true){
          throw new Error('Server tidak mengonfirmasi perubahan akun.');
        }

        alert(data.message||'Perubahan akun anggota berhasil.');
        await dashboardView();

      }catch(err){
        alert('Gagal: '+err.message);
        button.disabled=false;
        button.textContent=originalText;
      }
    });
  });
                            
}

/* =========================
   FORM KEUANGAN
========================= */

function bindFinanceForms(){

  // =====================================
  // PEMBAYARAN IURAN
  // =====================================
  const payment=document.querySelector('#payment-form');

  payment?.addEventListener('submit',async e=>{
    e.preventDefault();

    const fd=new FormData(payment);
    const b=document.querySelector('#save-payment');
    const m=document.querySelector('#payment-message');

    const duesId=String(fd.get('dues_id')||'');
    const amount=Number(fd.get('amount'));
    const opt=document.querySelector('#payment-dues')?.selectedOptions[0];
    const remaining=Number(opt?.dataset.remaining||0);

    if(!duesId||!Number.isInteger(amount)||amount<=0||amount>remaining){
      m.textContent=`Nominal harus lebih dari 0 dan tidak melebihi sisa tagihan (${rupiah(remaining)}).`;
      return;
    }

    b.disabled=true;

    try{
      const r=await supabase.from('payments').insert({
        dues_id:duesId,
        amount,
        method:String(fd.get('method')),
        paid_at:String(fd.get('paid_at')),
        note:String(fd.get('note')||'').trim()||null,
        received_by:profile.id
      });

      if(r.error)throw r.error;
      m.textContent='Pembayaran berhasil dicatat.';
      await dashboardView();

    }catch(err){
      m.textContent='Gagal: '+err.message;
      b.disabled=false;
    }
  });


  // =====================================
  // SIMPAN KAS MASUK
  // =====================================
  const income=document.querySelector('#income-form');

  income?.addEventListener('submit',async e=>{
    e.preventDefault();

    const fd=new FormData(income);
    const b=document.querySelector('#save-income');
    const m=document.querySelector('#income-message');
    const amount=Number(fd.get('amount'));

    if(!Number.isInteger(amount)||amount<=0){
      m.textContent='Nominal harus berupa angka lebih dari 0.';
      return;
    }

    b.disabled=true;

    try{
      const r=await supabase.from('cash_incomes').insert({
        location_id:String(fd.get('location_id')),
        title:String(fd.get('title')).trim(),
        category:String(fd.get('category')),
        amount,
        income_date:String(fd.get('income_date')),
        payment_method:String(fd.get('payment_method')),
        description:String(fd.get('description')||'').trim()||null,
        recorded_by:profile.id
      });

      if(r.error)throw r.error;
      m.textContent='Kas masuk berhasil dicatat.';
      await dashboardView();

    }catch(err){
      m.textContent='Gagal: '+err.message;
      b.disabled=false;
    }
  });


  // =====================================
  // SIMPAN PENGELUARAN
  // =====================================
  const expense=document.querySelector('#expense-form');

  expense?.addEventListener('submit',async e=>{
    e.preventDefault();

    const fd=new FormData(expense);
    const b=document.querySelector('#save-expense');
    const m=document.querySelector('#expense-message');
    const amount=Number(fd.get('amount'));

    if(!Number.isInteger(amount)||amount<=0){
      m.textContent='Nominal harus berupa angka lebih dari 0.';
      return;
    }

    b.disabled=true;

    try{
      const r=await supabase.from('expenses').insert({
        location_id:String(fd.get('location_id')),
        title:String(fd.get('title')).trim(),
        category:String(fd.get('category')),
        amount,
        expense_date:String(fd.get('expense_date')),
        payment_method:String(fd.get('payment_method')),
        description:String(fd.get('description')||'').trim()||null,
        recorded_by:profile.id
      });

      if(r.error)throw r.error;
      m.textContent='Pengeluaran berhasil dicatat.';
      await dashboardView();

    }catch(err){
      m.textContent='Gagal: '+err.message;
      b.disabled=false;
    }
  });


  // =====================================
  // EDIT KAS MASUK DAN PENGELUARAN
  // =====================================
  document.querySelectorAll('.edit-finance').forEach(btn=>{
    btn.addEventListener('click',async()=>{
      const type=btn.dataset.type;
      const id=btn.dataset.id;

      const table=type==='income'?'cash_incomes':'expenses';
      const dateField=type==='income'?'income_date':'expense_date';

      const {data:record,error}=await supabase
        .from(table)
        .select('*')
        .eq('id',id)
        .maybeSingle();

      if(error||!record){
        alert('Gagal mengambil data transaksi: '+(error?.message||'Data tidak ditemukan.'));
        return;
      }

      const title=prompt('Nama / Uraian:',record.title);
      if(title===null)return;

      const category=prompt('Kategori:',record.category);
      if(category===null)return;

      const amountText=prompt('Nominal:',String(record.amount));
      if(amountText===null)return;

      const amount=Number(amountText);
      if(!Number.isInteger(amount)||amount<=0){
        alert('Nominal harus berupa angka lebih dari 0.');
        return;
      }

      const date=prompt('Tanggal (YYYY-MM-DD):',record[dateField]);
      if(date===null)return;

      const method=prompt('Metode pembayaran:',record.payment_method);
      if(method===null)return;

      const description=prompt('Keterangan:',record.description||'');
      if(description===null)return;

      if(!confirm('Simpan perubahan transaksi ini?'))return;

      btn.disabled=true;

      try{
        const r=await supabase
          .from(table)
          .update({
            title:title.trim(),
            category:category.trim(),
            amount,
            [dateField]:date,
            payment_method:method.trim(),
            description:description.trim()||null
          })
          .eq('id',id);

        if(r.error)throw r.error;

        alert('Transaksi berhasil diperbarui.');
        await dashboardView();

      }catch(err){
        alert('Gagal memperbarui transaksi: '+err.message);
        btn.disabled=false;
      }
    });
  });


  // =====================================
  // HAPUS KAS MASUK DAN PENGELUARAN
  // =====================================
  document.querySelectorAll('.delete-finance').forEach(btn=>{
    btn.addEventListener('click',async()=>{
      const type=btn.dataset.type;
      const id=btn.dataset.id;

      const table=type==='income'?'cash_incomes':'expenses';
      const label=type==='income'?'Kas Masuk':'Pengeluaran';

      if(!confirm(`Yakin ingin menghapus data ${label} ini? Data yang dihapus tidak dapat dikembalikan.`)){
        return;
      }

      btn.disabled=true;

      try{
        const r=await supabase
          .from(table)
          .delete()
          .eq('id',id);

        if(r.error)throw r.error;

        alert(label+' berhasil dihapus.');
        await dashboardView();

      }catch(err){
        alert('Gagal menghapus: '+err.message);
        btn.disabled=false;
      }
    });
  });

}


async function profilSayaContent(){

  // PROFIL PENGURUS
  if(!profile?.member_id){

    const {data,error}=await supabase
      .from('profiles')
      .select('full_name,role,photo_url,location_id')
      .eq('id',profile.id)
      .maybeSingle();

    if(error){
      console.error('Gagal membaca profil pengurus:',error);
      return `
        <section class="panel">
          <h3>Profil Saya</h3>
          <p>Gagal membaca data profil.</p>
          <p class="muted">${esc(error.message)}</p>
        </section>
      `;
    }

    if(!data){
      return `
        <section class="panel">
          <h3>Profil Saya</h3>
          <p>Data profil tidak ditemukan.</p>
        </section>
      `;
    }

    const nama=data.full_name||'Pengurus';

    const foto=data.photo_url
  ? `<img src="${esc(data.photo_url)}" alt="Foto profil"
      style="width:90px;height:90px;min-width:90px;object-fit:cover;border-radius:50%;display:block;">`
  : `<div class="avatar" style="width:90px;height:90px;min-width:90px;font-size:30px;border-radius:50%;">
      ${esc(nama.slice(0,1).toUpperCase())}
    </div>`;

    return `
      <section class="panel">
        <h3>Profil Saya</h3>

        <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;margin:20px 0;">
          ${foto}
          <div>
            <h2 style="margin:0 0 8px;">${esc(nama)}</h2>
            <span class="pill">${esc(data.role||'Pengurus')}</span>
          </div>
        </div>

        <div style="margin-top:20px;">
          <p><b>Nama lengkap</b><br>${esc(nama)}</p>
          <p><b>Jabatan</b><br>${esc(data.role||'—')}</p>
        </div>
      </section>
    `;
  }

  // PROFIL ANGGOTA
  const {data,error}=await supabase
    .from('members')
    .select(`
      member_no,
      full_name,
      photo_url,
      address,
      whatsapp,
      join_date,
      belt_level,
      status
    `)
    .eq('id',profile.member_id)
    .maybeSingle();

  if(error){
    console.error('Gagal membaca profil anggota:',error);
    return `
      <section class="panel">
        <h3>Profil Saya</h3>
        <p>Gagal membaca data profil anggota.</p>
        <p class="muted">${esc(error.message)}</p>
      </section>
    `;
  }

  if(!data){
    return `
      <section class="panel">
        <h3>Profil Saya</h3>
        <p>Data anggota tidak ditemukan.</p>
      </section>
    `;
  }

  
const nama = data.full_name || 'Anggota';

const foto = data.photo_url
  ? `<img src="${esc(data.photo_url)}" alt="Foto profil"
      style="width:90px;height:90px;min-width:90px;object-fit:cover;border-radius:50%;display:block;">`
  : `<div class="avatar" style="width:90px;height:90px;min-width:90px;font-size:30px;border-radius:50%;display:flex;align-items:center;justify-content:center;">
      ${esc(nama.slice(0,1).toUpperCase())}
    </div>`;


  const tanggal=data.join_date
    ? new Date(data.join_date+'T00:00:00').toLocaleDateString('id-ID',{
        day:'numeric',
        month:'long',
        year:'numeric'
      })
    : '—';

  return `
    <section class="panel">
      <h3>Profil Saya</h3>

      <div style="display:flex;align-items:center;gap:20px;flex-wrap:wrap;margin:20px 0;">
        ${foto}
        <div>
          <h2 style="margin:0 0 8px;">${esc(data.full_name||'—')}</h2>
          <span class="pill">${esc(data.member_no||'—')}</span>
        </div>
      </div>

      <div class="stats">
        <article class="stat">
          <span>Nomor Anggota</span>
          <strong>${esc(data.member_no||'—')}</strong>
        </article>

        <article class="stat">
          <span>Tingkat Sabuk</span>
          <strong>${esc(data.belt_level||'—')}</strong>
        </article>

        <article class="stat">
          <span>Status Anggota</span>
          <strong>${esc(data.status||'—')}</strong>
        </article>
      </div>

      <div style="margin-top:20px;">
        <p><b>Nama lengkap</b><br>${esc(data.full_name||'—')}</p>
        <p><b>Alamat</b><br>${esc(data.address||'—')}</p>
        <p><b>WhatsApp</b><br>${esc(data.whatsapp||'—')}</p>
        <p><b>Tanggal bergabung</b><br>${esc(tanggal)}</p>
      </div>
    </section>
  `;
}



async function absensiSayaContent(){
  if(profile.role!=='anggota'||!profile.member_id){
    return `
      <section class="panel">
        <h3>Absensi Saya</h3>
        <p>Akun belum terhubung dengan data anggota.</p>
        <p>Silakan hubungi pengurus.</p>
      </section>
    `;
  }

  try{
    const {data,error}=await supabase
      .from('attendance')
      .select(`
        id,
        status,
        notes,
        created_at,
        meetings!inner(
          title,
          meeting_date
        )
      `)
      .eq('member_id',profile.member_id)
      .order('created_at',{ascending:false});

    if(error)throw error;

    const rows=data||[];

    const jumlah={
      hadir:0,
      izin:0,
      sakit:0,
      alfa:0
    };

    rows.forEach(x=>{
      const s=String(x.status||'').toLowerCase();
      if(Object.hasOwn(jumlah,s)){
        jumlah[s]++;
      }
    });

    const labels={
      hadir:'Hadir',
      izin:'Izin',
      sakit:'Sakit',
      alfa:'Alfa'
    };

    const tanggal=value=>{
      if(!value)return '—';

      return new Date(value+'T00:00:00')
        .toLocaleDateString('id-ID',{
          day:'numeric',
          month:'long',
          year:'numeric'
        });
    };

    return `
      <section class="stats">
        <article class="stat">
          <span>Total Pertemuan</span>
          <strong>${rows.length}</strong>
        </article>

        <article class="stat">
          <span>Hadir</span>
          <strong>${jumlah.hadir}</strong>
        </article>

        <article class="stat">
          <span>Izin</span>
          <strong>${jumlah.izin}</strong>
        </article>

        <article class="stat">
          <span>Sakit</span>
          <strong>${jumlah.sakit}</strong>
        </article>

        <article class="stat">
          <span>Alfa</span>
          <strong>${jumlah.alfa}</strong>
        </article>
      </section>

      <section class="panel">
        <h3>Riwayat Absensi Saya</h3>

        ${!rows.length?`
          <p>Belum ada riwayat absensi.</p>
        `:`
          <div style="overflow:auto">
            <table>
              <thead>
                <tr>
                  <th>Tanggal</th>
                  <th>Kegiatan</th>
                  <th>Status</th>
                  <th>Catatan</th>
                </tr>
              </thead>
              <tbody>
                ${rows.map(x=>{
                  const s=String(x.status||'').toLowerCase();

                  return `
                    <tr>
                      <td>${esc(tanggal(x.meetings?.meeting_date))}</td>
                      <td>${esc(x.meetings?.title||'—')}</td>
                      <td>${esc(labels[s]||x.status||'—')}</td>
                      <td>${esc(x.notes||'—')}</td>
                    </tr>
                  `;
                }).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;

  }catch(err){
    console.error('Absensi Saya:',err);

    return `
      <section class="panel">
        <h3>Absensi Saya</h3>
        <p class="error">Gagal memuat absensi: ${esc(err.message)}</p>
      </section>
    `;
  }
}


/* =========================
   INISIALISASI APLIKASI
========================= */

async function initializeApp(){
  if(!isConfigured){
    loginView();
    return;
  }

  await refreshAppLogo();

  supabase.auth.onAuthStateChange((_event,session)=>{
    if(!session){
      profile=null;
      activeMenu='Dashboard';
      loginView();
    }
  });

  const {data:{session}}=await supabase.auth.getSession();

  if(session){
    await dashboardView();
  }else{
    loginView();
  }
}

initializeApp();

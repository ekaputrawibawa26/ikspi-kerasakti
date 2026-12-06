import './style.css';
import { supabase, isConfigured, usernameToInternalEmail } from './supabase.js';

const app = document.querySelector('#app');
const roleNames = {
  ketua_pusat: 'Ketua / Pengurus Pusat', admin_pusat: 'Admin Pusat',
  pengurus_lokasi: 'Pengurus Lokasi', pelatih: 'Pelatih', bendahara: 'Bendahara', anggota: 'Anggota'
};
const menus = {
  ketua_pusat: ['Dashboard','Data Anggota','Lokasi Latihan','Absensi','Kas & Keuangan','Jadwal & Agenda','Pengumuman','Galeri','Prestasi','Pengaturan'],
  admin_pusat: ['Dashboard','Data Anggota','Lokasi Latihan','Absensi','Kas & Keuangan','Jadwal & Agenda','Pengumuman','Galeri','Prestasi','Pengaturan'],
  pengurus_lokasi: ['Dashboard','Data Anggota','Absensi','Kas & Keuangan','Jadwal & Agenda','Pengumuman','Galeri','Prestasi'],
  pelatih: ['Dashboard','Data Anggota','Absensi','Jadwal & Agenda','Prestasi'],
  bendahara: ['Dashboard','Kas & Keuangan','Laporan'],
  anggota: ['Dashboard','Profil Saya','Absensi Saya','Kas Saya','Jadwal & Agenda','Pengumuman','Galeri','Prestasi Saya']
};
let profile = null;
let activeMenu = 'Dashboard';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

function loginView(message = '') {
  app.innerHTML = `<main class="login-page"><section class="login-card">
    <div class="crest">IK</div><div class="overline">SISTEM MANAJEMEN PERGURUAN</div>
    <h1>IKSPI <span>KERASAKTI</span></h1><p class="muted">Silakan masuk dengan akun organisasi Anda.</p>
    ${!isConfigured ? `<div class="notice"><b>Database belum dihubungkan.</b><br>Isi URL dan anon key Supabase pada file <code>src/supabase.js</code>, lalu jalankan kembali aplikasi.</div>` : ''}
    <form id="login-form"><label>Username</label><input name="username" required minlength="3" maxlength="32" autocomplete="username" placeholder="Contoh: adminpusat"/><label>Password</label><input name="password" type="password" required autocomplete="current-password" placeholder="Masukkan password"/><button ${!isConfigured ? 'disabled' : ''}>Masuk</button></form>
    <p class="error">${esc(message)}</p><small>Jika lupa password atau akun belum aktif, hubungi pengurus yang berwenang.</small>
  </section></main>`;
  document.querySelector('#login-form').addEventListener('submit', doLogin);
}
async function doLogin(e) {
  e.preventDefault();
  const fd = new FormData(e.currentTarget); const username = String(fd.get('username')).trim(); const password = String(fd.get('password'));
  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) return loginView('Format username tidak valid. Gunakan 3–32 huruf, angka, titik, garis bawah, atau strip.');
  const { error } = await supabase.auth.signInWithPassword({ email: usernameToInternalEmail(username), password });
  if (error) return loginView('Username atau password salah, atau akun belum tersedia.');
  await dashboardView();
}
async function getProfile() {
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return null;
  const { data, error } = await supabase.from('profiles').select('id, username, full_name, role, location_id, is_active, locations(name)').eq('id', user.id).single();
  if (error || !data || !data.is_active) { await supabase.auth.signOut(); return null; }
  return data;
}
async function countRows(table, query = q => q) {
  let q = supabase.from(table).select('*', {count:'exact', head:true});
  q = query(q); const { count, error } = await q;
  return error ? '—' : (count ?? 0).toLocaleString('id-ID');
}
async function dashboardView() {
  profile = await getProfile();
  if (!profile) return loginView('Profil akun belum dibuat atau akun dinonaktifkan. Silakan hubungi admin.');
  const central = ['ketua_pusat','admin_pusat'].includes(profile.role);
  const scoped = q => central ? q : q.eq('location_id', profile.location_id);
  const [members, locations, meetings, dues] = await Promise.all([
    countRows('members', q => scoped(q).eq('status','aktif')),
    countRows('locations', q => central ? q : q.eq('id', profile.location_id)),
    countRows('meetings', q => scoped(q)),
    countRows('dues', q => scoped(q).gt('remaining_amount',0))
  ]);
  const roleMenu = menus[profile.role] || ['Dashboard'];
  app.innerHTML = `<div class="layout"><aside class="sidebar"><div class="brand"><div class="crest small">IK</div><div><b>IKSPI</b><span>KERASAKTI</span></div></div><div class="nav-label">MENU UTAMA</div><nav>${roleMenu.map(m=>`<button class="nav-item ${m===activeMenu?'selected':''}" data-menu="${esc(m)}">${esc(m)}</button>`).join('')}</nav><button id="logout" class="logout">Keluar akun</button></aside>
    <main class="main"><header class="topbar"><div><div class="overline">SISTEM MANAJEMEN PERGURUAN</div><h1>${esc(activeMenu)}</h1></div><div class="user-chip"><div class="avatar">${esc((profile.full_name||'I').slice(0,1).toUpperCase())}</div><div><b>${esc(profile.full_name||profile.username)}</b><small>${esc(roleNames[profile.role]||profile.role)}</small></div></div></header>
    <section class="welcome"><div><span class="pill">${esc(roleNames[profile.role]||profile.role)}</span><h2>Selamat datang, ${esc(profile.full_name||profile.username)}!</h2><p>Kelola kegiatan perguruan dengan tertib dan terdata.</p></div><div class="welcome-mark">🥋</div></section>
    ${activeMenu==='Dashboard' ? `<section class="stats"><article class="stat"><span>Anggota aktif</span><strong>${members}</strong><small>Data anggota</small></article><article class="stat"><span>Lokasi latihan</span><strong>${locations}</strong><small>Lokasi dalam akses Anda</small></article><article class="stat"><span>Pertemuan tercatat</span><strong>${meetings}</strong><small>Riwayat latihan</small></article><article class="stat"><span>Tagihan belum lunas</span><strong>${dues}</strong><small>Perlu ditindaklanjuti</small></article></section>
    <section class="panel"><h3>Akses dan keamanan</h3><p>Menu yang tampil disesuaikan dengan jabatan akun. Data tetap dibatasi oleh kebijakan keamanan database, bukan hanya disembunyikan dari tampilan.</p><p class="muted">Lokasi akun: <b>${esc(profile.locations?.name || (central?'Seluruh lokasi':'Belum ditentukan'))}</b></p></section>` : `<section class="panel"><h3>${esc(activeMenu)}</h3><p>Kerangka menu <b>${esc(activeMenu)}</b> sudah disiapkan. Modul ini akan diaktifkan bertahap setelah pengaturan data dan hak akses selesai.</p><p class="muted">Akun Anda: ${esc(profile.username)} · ${esc(roleNames[profile.role]||profile.role)}</p></section>`}
    <footer>IKSPI KERASAKTI · Sistem Manajemen Perguruan</footer></main></div>`;
  document.querySelectorAll('[data-menu]').forEach(b=>b.addEventListener('click',()=>{activeMenu=b.dataset.menu;dashboardView();}));
  document.querySelector('#logout').addEventListener('click',async()=>{await supabase.auth.signOut();profile=null;activeMenu='Dashboard';loginView();});
}
async function initializeApp() {
  if (!isConfigured) {
    loginView();
    return;
  }

  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      profile = null;
      activeMenu = 'Dashboard';
      loginView();
    }
  });

  const { data: { session } } = await supabase.auth.getSession();

  if (session) {
    await dashboardView();
  } else {
    loginView();
  }
}

initializeApp();


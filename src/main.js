
import './style.css';
import {
  supabase,
  isConfigured,
  usernameToInternalEmail,
  createMemberAccount,
  createManagementAccount,
  getAppLogo,
  uploadAppLogo
} from './supabase.js';

const app = document.querySelector('#app');

const roleNames = {
  ketua_ranting: 'Ketua Ranting',
  sekretaris: 'Sekretaris',
  pelatih: 'Pelatih',
  bendahara: 'Bendahara',
  anggota: 'Anggota'
};


const menus = {
  ketua_ranting: [
    'Dashboard',
    'Data Anggota',
    'Manajemen Akun Pengurus',
    'Lokasi Latihan',
    'Absensi',
    'Kas & Keuangan',
    'Jadwal & Agenda',
    'Pengumuman',
    'Galeri',
    'Prestasi',
    'Pengaturan'
  ],
  sekretaris: [
    'Dashboard',
    'Data Anggota',
    'Absensi',
    'Jadwal & Agenda',
    'Pengumuman',
    'Galeri',
    'Prestasi'
  ],
  pelatih: [
    'Dashboard',
    'Data Anggota',
    'Absensi',
    'Jadwal & Agenda',
    'Prestasi'
  ],
  bendahara: [
    'Dashboard',
    'Kas & Keuangan',
    'Laporan'
  ],
  anggota: [
    'Dashboard',
    'Profil Saya',
    'Absensi Saya',
    'Kas Saya',
    'Jadwal & Agenda',
    'Pengumuman',
    'Galeri',
    'Prestasi Saya'
  ]
};


let profile = null;
let activeMenu = 'Dashboard';
let appLogo = null;

const esc = s => String(s ?? '').replace(
  /[&<>"']/g,
  c => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  }[c])
);

function logoHTML(className = 'crest') {
  if (appLogo) {
    return `
      <img
        src="${esc(appLogo)}"
        alt="Logo IKSPI KERASAKTI"
        class="${esc(className)}"
        style="object-fit:contain; background:white;"
      />
    `;
  }

  return `<div class="${esc(className)}">IK</div>`;
}

async function refreshAppLogo() {
  try {
    appLogo = await getAppLogo();
  } catch (error) {
    console.error('GAGAL MEMBACA LOGO:', error);
    appLogo = null;
  }
}

function loginView(message = '') {
  app.innerHTML = `
    <main class="login-page">
      <section class="login-card">

        ${logoHTML('crest')}

        <div class="overline">
          SISTEM MANAJEMEN PERGURUAN
        </div>

        <h1>IKSPI <span>KERASAKTI</span></h1>

        <p class="muted">
          Silakan masuk dengan akun organisasi Anda.
        </p>

        ${!isConfigured ? `
          <div class="notice">
            <b>Database belum dihubungkan.</b><br>
            Periksa URL dan Publishable Key Supabase.
          </div>
        ` : ''}

        <form id="login-form">
          <label>Username</label>
          <input
            name="username"
            required
            minlength="3"
            maxlength="32"
            autocomplete="username"
            placeholder="Contoh: adminpusat"
          />

          <label>Password</label>
          <input
            name="password"
            type="password"
            required
            autocomplete="current-password"
            placeholder="Masukkan password"
          />

          <button ${!isConfigured ? 'disabled' : ''}>
            Masuk
          </button>
        </form>

        <p class="error">${esc(message)}</p>

        <small>
          Jika lupa password atau akun belum aktif,
          hubungi pengurus yang berwenang.
        </small>
      </section>
    </main>
  `;

  document
    .querySelector('#login-form')
    .addEventListener('submit', doLogin);
}

async function doLogin(e) {
  e.preventDefault();

  const fd = new FormData(e.currentTarget);
  const username = String(fd.get('username')).trim();
  const password = String(fd.get('password'));

  if (!/^[a-zA-Z0-9._-]{3,32}$/.test(username)) {
    return loginView(
      'Format username tidak valid. Gunakan 3–32 karakter.'
    );
  }

  const { error } = await supabase.auth.signInWithPassword({
    email: usernameToInternalEmail(username),
    password
  });

  if (error) {
    console.error('LOGIN ERROR:', error);
    return loginView('Gagal login: ' + error.message);
  }

  activeMenu = 'Dashboard';
  await refreshAppLogo();
  await dashboardView();
}

async function getProfile() {
  const {
    data: { user },
    error: userError
  } = await supabase.auth.getUser();

  if (userError) {
    return { profileError: userError.message };
  }

  if (!user) {
    return {
      profileError: 'Sesi login tidak ditemukan.'
    };
  }

  const { data, error } = await supabase
    .from('profiles')
    .select(
      'id, username, full_name, role, location_id, is_active, locations(name)'
    )
    .eq('id', user.id)
    .single();

  if (error) {
    console.error('PROFILE ERROR:', error);
    return { profileError: error.message };
  }

  if (!data) {
    return {
      profileError: 'Profil akun tidak ditemukan.'
    };
  }

  if (!data.is_active) {
    return {
      profileError: 'Akun belum aktif. Hubungi admin.'
    };
  }

  return data;
}

async function countRows(table, query = q => q) {
  let q = supabase
    .from(table)
    .select('*', { count: 'exact', head: true });

  q = query(q);

  const { count, error } = await q;

  return error ? '—' : (count ?? 0).toLocaleString('id-ID');
}

function canManageMembers() {
  return [
    'ketua_ranting',
    'sekretaris',
    'pelatih'
  ].includes(profile?.role);
}

function canManageLogo() {
  return profile?.role === 'ketua_ranting';
}

function usernameFromName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.|\.$/g, '')
    .slice(0, 32);
}

async function getMemberData() {
  let locationsQuery = supabase
    .from('locations')
    .select('id, name')
    .eq('is_active', true)
    .order('name');

  if (profile.role !== 'ketua_ranting') {
    locationsQuery = locationsQuery.eq(
      'id',
      profile.location_id
    );
  }

  const { data: locations, error: locationError } =
    await locationsQuery;

  if (locationError) {
    throw new Error(
      'Gagal mengambil lokasi: ' + locationError.message
    );
  }

  let membersQuery = supabase
    .from('members')
    .select(
      'id, member_no, full_name, whatsapp, belt_level, status, location_id, created_at'
    );

  if (profile.role !== 'ketua_ranting') {
    membersQuery = membersQuery.eq(
      'location_id',
      profile.location_id
    );
  }

  const { data: members, error: memberError } =
    await membersQuery;

  if (memberError) {
    throw new Error(
      'Gagal mengambil data anggota: ' + memberError.message
    );
  }

  return {
    locations: locations || [],
    members: members || []
  };
}

async function dataAnggotaContent() {
  try {
    const { locations, members } = await getMemberData();

    const canAdd = canManageMembers();

    const locationOptions = locations.map(location => `
      <option value="${esc(location.id)}">
        ${esc(location.name)}
      </option>
    `).join('');

    const locationNames = Object.fromEntries(
      locations.map(location => [
        location.id,
        location.name
      ])
    );

    return `
      ${canAdd ? `
        <section class="panel" style="padding:20px; border-radius:14px;">
          <h3 style="margin:0 0 6px; color:#17365d;">
            🥋 Tambah Anggota Baru
          </h3>

          <p class="muted" style="margin:0 0 22px; font-size:13px;">
            Pendaftaran anggota sekaligus pembuatan akun login.
          </p>

          ${locations.length === 0 ? `
            <p class="error">
              Lokasi latihan belum tersedia atau belum dapat diakses.
            </p>
          ` : `
            <form id="member-form" style="display:flex; flex-direction:column; gap:8px;">

              <div>
                <label>Nama lengkap anggota *</label>
                <input
                  name="full_name"
                  id="member-full-name"
                  required
                  placeholder="Masukkan nama lengkap"
                />
              </div>

              <div>
                <label>Username untuk login *</label>
                <input
                  name="username"
                  id="member-username"
                  required
                  minlength="3"
                  maxlength="32"
                  placeholder="Username anggota"
                />
                <small class="muted">
                  Otomatis dibuat dari nama. Bisa diubah jika sudah digunakan.
                </small>
              </div>

              <div>
                <label>Password awal *</label>
                <input
                  name="password"
                  type="password"
                  required
                  minlength="8"
                  placeholder="Minimal 8 karakter"
                />
              </div>

              <div>
                <label>Lokasi latihan *</label>
                <select name="location_id" required>
                  <option value="">Pilih lokasi latihan</option>
                  ${locationOptions}
                </select>
              </div>

              <div>
                <label>Alamat</label>
                <textarea
                  name="address"
                  rows="3"
                  placeholder="Alamat anggota"
                ></textarea>
              </div>

              <div>
                <label>Nomor WhatsApp</label>
                <input
                  name="whatsapp"
                  type="tel"
                  placeholder="Contoh: 081234567890"
                />
              </div>

              <div>
                <label>Tanggal bergabung</label>
                <input name="join_date" type="date" />
              </div>

              <div>
                <label>Tingkat sabuk</label>
                <input
                  name="belt_level"
                  placeholder="Contoh: Polos"
                />
              </div>

              <button
                type="submit"
                id="save-member"
                style="width:100%; padding:15px; margin-top:12px; border:0; border-radius:10px; background:#b91c1c; color:white; font-weight:700; font-size:15px;"
              >
                Simpan Anggota dan Buat Akun
              </button>

              <p id="member-message"></p>
            </form>
          `}
        </section>
      ` : ''}

      <section class="panel">
        <h3>Daftar Anggota</h3>
        <p class="muted">
          Jumlah anggota ditemukan: ${members.length}
        </p>

        ${members.length === 0 ? `
          <p>Belum ada data anggota.</p>
        ` : `
          <div style="width:100%; overflow-x:auto; border-radius:10px;">
            <table style="width:100%; min-width:750px; border-collapse:collapse; background:white; font-size:13px;">
              <thead>
                <tr style="background:#eaf0f8; color:#17365d;">
                  <th style="padding:13px 10px; text-align:left;">No. Anggota</th>
                  <th style="padding:13px 10px; text-align:left;">Nama Anggota</th>
                  <th style="padding:13px 10px; text-align:left;">Lokasi</th>
                  <th style="padding:13px 10px; text-align:left;">WhatsApp</th>
                  <th style="padding:13px 10px; text-align:left;">Sabuk</th>
                  <th style="padding:13px 10px; text-align:center;">Status</th>
                </tr>
              </thead>
              <tbody>
                ${members.map(member => `
                  <tr style="border-bottom:1px solid #e5e7eb;">
                    <td style="padding:12px 10px; white-space:nowrap; font-weight:600;">
                      ${esc(member.member_no || '-')}
                    </td>
                    <td style="padding:12px 10px; font-weight:600;">
                      ${esc(member.full_name || '-')}
                    </td>
                    <td style="padding:12px 10px;">
                      ${esc(locationNames[member.location_id] || '-')}
                    </td>
                    <td style="padding:12px 10px; white-space:nowrap;">
                      ${esc(member.whatsapp || '-')}
                    </td>
                    <td style="padding:12px 10px; white-space:nowrap;">
                      ${esc(member.belt_level || '-')}
                    </td>
                    <td style="padding:12px 10px; text-align:center;">
                      <span style="display:inline-block; padding:5px 10px; border-radius:20px; background:#dcfce7; color:#166534; font-size:12px; font-weight:600;">
                        ${esc(member.status || '-')}
                      </span>
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        `}
      </section>
    `;
  } catch (error) {
    console.error('MEMBER DATA ERROR:', error);

    return `
      <section class="panel">
        <h3>Data Anggota</h3>
        <p class="error">${esc(error.message)}</p>
      </section>
    `;
  }
}

function pengaturanContent() {
  if (!canManageLogo()) {
    return `
      <section class="panel">
        <h3>Pengaturan</h3>
        <p>Anda tidak memiliki izin untuk mengubah logo aplikasi.</p>
      </section>
    `;
  }

  return `
    <section class="panel" style="padding:20px;">
      <h3>Pengaturan Logo Aplikasi</h3>

      <p class="muted">
        Unggah logo baru atau ganti logo yang sedang digunakan.
      </p>

      <div style="margin:20px 0; text-align:center;">
        <div
          style="width:160px; height:160px; margin:auto; display:flex; align-items:center; justify-content:center; border:1px dashed #94a3b8; border-radius:14px; background:#f8fafc; overflow:hidden;"
        >
          <img
            id="logo-preview"
            src="${esc(appLogo || '')}"
            alt="Pratinjau logo"
            style="display:${appLogo ? 'block' : 'none'}; width:100%; height:100%; object-fit:contain;"
          />

          <span
            id="logo-placeholder"
            style="display:${appLogo ? 'none' : 'block'}; font-size:32px; font-weight:bold; color:#17365d;"
          >
            IK
          </span>
        </div>
      </div>

      <form id="logo-form">
        <label for="logo-file">
          Pilih gambar logo dari HP
        </label>

        <input
          id="logo-file"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          style="width:100%; margin:12px 0;"
        />

        <small class="muted">
          Format PNG, JPG, atau WEBP. Maksimal 5 MB.
        </small>

        <button
          type="submit"
          id="save-logo"
          style="width:100%; padding:14px; margin-top:18px; border:0; border-radius:10px; background:#b91c1c; color:white; font-weight:700;"
        >
          Simpan Logo
        </button>

        <p id="logo-message" aria-live="polite"></p>
      </form>
    </section>
  `;
}

async function dashboardView() {
  const result = await getProfile();

  if (result?.profileError) {
    await supabase.auth.signOut();
    profile = null;
    return loginView(
      'Gagal membaca profil: ' + result.profileError
    );
  }

  if (!result) {
    profile = null;
    return loginView(
      'Profil akun belum tersedia. Silakan hubungi admin.'
    );
  }

  profile = result;

  const central = profile.role === 'ketua_ranting';

  const scoped = q =>
    central
      ? q
      : q.eq('location_id', profile.location_id);

  const [members, locations, meetings, dues] =
    await Promise.all([
      countRows(
        'members',
        q => scoped(q).eq('status', 'aktif')
      ),
      countRows(
        'locations',
        q => central
          ? q
          : q.eq('id', profile.location_id)
      ),
      countRows('meetings', q => scoped(q)),
      countRows(
        'dues',
        q => scoped(q).gt('remaining_amount', 0)
      )
    ]);

  const roleMenu =
    menus[profile.role] || ['Dashboard'];

  let content = '';

  if (activeMenu === 'Dashboard') {
    content = `
      <section class="stats">
        <article class="stat">
          <span>Anggota aktif</span>
          <strong>${members}</strong>
          <small>Data anggota</small>
        </article>

        <article class="stat">
          <span>Lokasi latihan</span>
          <strong>${locations}</strong>
          <small>Lokasi dalam akses Anda</small>
        </article>

        <article class="stat">
          <span>Pertemuan tercatat</span>
          <strong>${meetings}</strong>
          <small>Riwayat latihan</small>
        </article>

        <article class="stat">
          <span>Tagihan belum lunas</span>
          <strong>${dues}</strong>
          <small>Perlu ditindaklanjuti</small>
        </article>
      </section>

      <section class="panel">
        <h3>Akses dan keamanan</h3>
        <p>
          Menu yang tampil disesuaikan dengan jabatan akun.
          Data tetap dibatasi oleh kebijakan keamanan database.
        </p>
        <p class="muted">
          Lokasi akun:
          <b>
            ${esc(
              profile.locations?.name ||
              (central ? 'Seluruh lokasi' : 'Belum ditentukan')
            )}
          </b>
        </p>
      </section>
    `;
  } else if (activeMenu === 'Data Anggota') {
    content = await dataAnggotaContent();
  } else if (activeMenu === 'Pengaturan') {
    content = pengaturanContent();
  } else {
    content = `
      <section class="panel">
        <h3>${esc(activeMenu)}</h3>
        <p>
          Kerangka menu <b>${esc(activeMenu)}</b>
          sudah disiapkan. Modul ini akan diaktifkan
          bertahap setelah pengaturan data dan hak akses selesai.
        </p>
        <p class="muted">
          Akun Anda:
          ${esc(profile.username)} ·
          ${esc(roleNames[profile.role] || profile.role)}
        </p>
      </section>
    `;
  }

  app.innerHTML = `
    <div class="layout">
      <aside class="sidebar">
        <div class="brand">
          ${logoHTML('crest small')}
          <div>
            <b>IKSPI</b>
            <span>KERASAKTI</span>
          </div>
        </div>

        <div class="nav-label">MENU UTAMA</div>

        <nav>
          ${roleMenu.map(m => `
            <button
              class="nav-item ${m === activeMenu ? 'selected' : ''}"
              data-menu="${esc(m)}"
            >
              ${esc(m)}
            </button>
          `).join('')}
        </nav>

        <button id="logout" class="logout">
          Keluar akun
        </button>
      </aside>

      <main class="main">
        <header class="topbar">
          <div>
            <div class="overline">
              SISTEM MANAJEMEN PERGURUAN
            </div>
            <h1>${esc(activeMenu)}</h1>
          </div>

          <div class="user-chip">
            <div class="avatar">
              ${esc(
                (profile.full_name || 'I')
                  .slice(0, 1)
                  .toUpperCase()
              )}
            </div>
            <div>
              <b>
                ${esc(profile.full_name || profile.username)}
              </b>
              <small>
                ${esc(roleNames[profile.role] || profile.role)}
              </small>
            </div>
          </div>
        </header>

        <section class="welcome">
          <div>
            <span class="pill">
              ${esc(roleNames[profile.role] || profile.role)}
            </span>
            <h2>
              Selamat datang,
              ${esc(profile.full_name || profile.username)}!
            </h2>
            <p>
              Kelola kegiatan perguruan dengan tertib dan terdata.
            </p>
          </div>
          <div class="welcome-mark">🥋</div>
        </section>

        ${content}

        <footer>
          IKSPI KERASAKTI · Sistem Manajemen Perguruan
        </footer>
      </main>
    </div>
  `;

  document.querySelectorAll('[data-menu]').forEach(b => {
    b.addEventListener('click', () => {
      activeMenu = b.dataset.menu;
      dashboardView();
    });
  });

  document
    .querySelector('#logout')
    .addEventListener('click', async () => {
      await supabase.auth.signOut();
      profile = null;
      activeMenu = 'Dashboard';
      loginView();
    });

  const memberForm = document.querySelector('#member-form');

  if (memberForm) {
    const nameInput = document.querySelector('#member-full-name');
    const usernameInput = document.querySelector('#member-username');

    nameInput.addEventListener('input', () => {
      if (!usernameInput.dataset.edited) {
        usernameInput.value = usernameFromName(nameInput.value);
      }
    });

    usernameInput.addEventListener('input', () => {
      usernameInput.dataset.edited = 'true';
    });

    memberForm.addEventListener('submit', async e => {
      e.preventDefault();

      const button = document.querySelector('#save-member');
      const message = document.querySelector('#member-message');
      const fd = new FormData(memberForm);

      const memberData = {
        full_name: String(fd.get('full_name') || '').trim(),
        username: String(fd.get('username') || '').trim().toLowerCase(),
        password: String(fd.get('password') || ''),
        location_id: String(fd.get('location_id') || ''),
        address: String(fd.get('address') || '').trim(),
        whatsapp: String(fd.get('whatsapp') || '').trim(),
        join_date: String(fd.get('join_date') || ''),
        belt_level: String(fd.get('belt_level') || '').trim()
      };

      if (!memberData.full_name || !memberData.username) {
        message.textContent = 'Nama dan username wajib diisi.';
        return;
      }

      if (memberData.password.length < 8) {
        message.textContent = 'Password minimal 8 karakter.';
        return;
      }

      button.disabled = true;
      button.textContent = 'Menyimpan...';
      message.textContent =
        'Sedang membuat data anggota dan akun login...';

      try {
        const result = await createMemberAccount(memberData);

        message.textContent =
          `Berhasil! Nomor anggota: ${result.member_no}. ` +
          `Username login: ${result.username}.`;

        memberForm.reset();
        usernameInput.dataset.edited = '';

        await dashboardView();
      } catch (error) {
        console.error('CREATE MEMBER ERROR:', error);
        message.textContent =
          'Gagal menyimpan: ' + error.message;
        button.disabled = false;
        button.textContent = 'Simpan Anggota dan Buat Akun';
      }
    });
  }

  const logoForm = document.querySelector('#logo-form');

  if (logoForm) {
    const fileInput = document.querySelector('#logo-file');
    const preview = document.querySelector('#logo-preview');
    const placeholder = document.querySelector('#logo-placeholder');
    const saveButton = document.querySelector('#save-logo');
    const message = document.querySelector('#logo-message');

    fileInput.addEventListener('change', () => {
      const file = fileInput.files?.[0];

      if (!file) return;

      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        message.textContent = 'Gunakan gambar PNG, JPG, atau WEBP.';
        fileInput.value = '';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        message.textContent = 'Ukuran gambar maksimal 5 MB.';
        fileInput.value = '';
        return;
      }

      preview.src = URL.createObjectURL(file);
      preview.style.display = 'block';
      placeholder.style.display = 'none';
      message.textContent = 'Pratinjau logo siap. Tekan Simpan Logo jika sudah sesuai.';
    });

    logoForm.addEventListener('submit', async e => {
      e.preventDefault();

      const file = fileInput.files?.[0];

      if (!file) {
        message.textContent = 'Pilih gambar logo terlebih dahulu.';
        return;
      }

      if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
        message.textContent = 'Format gambar tidak didukung.';
        return;
      }

      if (file.size > 5 * 1024 * 1024) {
        message.textContent = 'Ukuran gambar maksimal 5 MB.';
        return;
      }

      saveButton.disabled = true;
      saveButton.textContent = 'Mengunggah...';
      message.textContent = 'Sedang mengunggah logo...';

      try {
        appLogo = await uploadAppLogo(file);

        message.textContent = 'Logo berhasil disimpan!';

        await dashboardView();
      } catch (error) {
        console.error('UPLOAD LOGO ERROR:', error);
        message.textContent =
          'Gagal mengunggah logo: ' + error.message;

        saveButton.disabled = false;
        saveButton.textContent = 'Simpan Logo';
      }
    });
  }
}

async function initializeApp() {
  if (!isConfigured) {
    loginView();
    return;
  }

  await refreshAppLogo();

  supabase.auth.onAuthStateChange((_event, session) => {
    if (!session) {
      profile = null;
      activeMenu = 'Dashboard';
      loginView();
    }
  });

  const {
    data: { session }
  } = await supabase.auth.getSession();

  if (session) {
    await dashboardView();
  } else {
    loginView();
  }
}

initializeApp();

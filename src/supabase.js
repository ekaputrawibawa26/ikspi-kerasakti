
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL =
  'https://orkttckinqcmznmkdszs.supabase.co';

const SUPABASE_ANON_KEY =
  'sb_publishable_0tVN4bzHTLbpzFNuujl91w_S4zZzQrz';

export const isConfigured =
  SUPABASE_URL.startsWith('https://') &&
  SUPABASE_ANON_KEY.length > 20;

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

export const usernameToInternalEmail = username =>
  `${username.trim().toLowerCase()}@ikspi.local`;

// PEMBANTU PEMANGGILAN EDGE FUNCTION
async function invokeEdgeFunction(functionName, body) {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  const { data, error } = await supabase.functions.invoke(
    functionName,
    { body }
  );

  if (error) {
    let serverMessage = data?.error || '';
    let status = '';

    if (error.context) {
      status = error.context.status || '';

      if (error.context instanceof Response) {
        try {
          const responseData = await error.context.clone().json();
          serverMessage =
            responseData?.error ||
            responseData?.message ||
            serverMessage;
        } catch {
          try {
            serverMessage = await error.context.clone().text();
          } catch {
            // Gunakan pesan error bawaan jika respons tidak terbaca.
          }
        }
      }
    }

    const message =
      serverMessage ||
      error.message ||
      'Terjadi kesalahan saat menghubungi server';

    throw new Error(
      status
        ? `${message} (HTTP ${status})`
        : message
    );
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
}

// MEMBUAT AKUN ANGGOTA
export const createMemberAccount = async (memberData) => {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  return await invokeEdgeFunction(
    'create-member-account',
    memberData
  );
};

// MEMBUAT AKUN PENGURUS

export async function createManagementAccount({
  username,
  full_name,
  password,
  role,
  location_ids,
  photo_base64,
  photo_mime
}) {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  if (!username || !full_name || !password || !role) {
    throw new Error('Semua data akun pengurus wajib diisi');
  }

  if (!Array.isArray(location_ids) || location_ids.length === 0) {
    throw new Error('Pilih minimal satu lokasi latihan');
  }

  if (!['sekretaris', 'pelatih', 'bendahara'].includes(role)) {
    throw new Error('Jabatan pengurus tidak valid');
  }

  return await invokeEdgeFunction(
    'create-management-account',
    {
      username,
      full_name,
      password,
      role,
      location_ids,
      photo_base64: photo_base64 || null,
      photo_mime: photo_mime || null
    }
  );
}


// MENGELOLA AKUN PENGURUS
export async function manageManagementAccount(profile_id, action) {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  if (!profile_id) {
    throw new Error('ID akun pengurus tidak ditemukan');
  }

  if (!['activate', 'deactivate', 'delete'].includes(action)) {
    throw new Error('Tindakan tidak valid');
  }

  return await invokeEdgeFunction(
    'manage-management-account',
    {
      profile_id,
      action
    }
  );
}

// MENGAMBIL LOGO APLIKASI
export const getAppLogo = async () => {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  const { data, error } = await supabase
    .from('app_settings')
    .select('logo_url')
    .eq('id', 1)
    .maybeSingle();

  if (error) throw error;

  return data?.logo_url || null;
};

// MENGUNGGAH LOGO APLIKASI
export const uploadAppLogo = async (file) => {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  if (!file) {
    throw new Error('Pilih gambar logo terlebih dahulu');
  }

  const extension =
    file.name.split('.').pop()?.toLowerCase() || 'png';

  const filePath = `logo-${Date.now()}.${extension}`;

  const { error: uploadError } = await supabase.storage
    .from('app-assets')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false
    });

  if (uploadError) throw uploadError;

  const { data } = supabase.storage
    .from('app-assets')
    .getPublicUrl(filePath);

  const logoUrl = data.publicUrl;

  const { error: updateError } = await supabase
    .from('app_settings')
    .update({ logo_url: logoUrl })
    .eq('id', 1);

  if (updateError) throw updateError;

  return logoUrl;
};

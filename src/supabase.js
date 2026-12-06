
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://orkttckinqcmznmkdszs.supabase.co';

const SUPABASE_ANON_KEY = 'sb_publishable_0tVN4bzHTLbpzFNuujl91w_S4zZzQrz';

export const isConfigured =
  SUPABASE_URL.startsWith('https://') &&
  SUPABASE_ANON_KEY.length > 20;

export const supabase = isConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;

export const usernameToInternalEmail = username =>
  `${username.trim().toLowerCase()}@ikspi.local`;

export const createMemberAccount = async (memberData) => {
  if (!supabase) {
    throw new Error('Supabase belum dikonfigurasi');
  }

  const { data, error } = await supabase.functions.invoke(
    'create-member-account',
    {
      body: memberData
    }
  );

  if (error) {
    throw new Error(
      data?.error || error.message || 'Gagal membuat akun anggota'
    );
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  return data;
};

// Mengambil logo aplikasi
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

// Mengunggah dan menyimpan logo baru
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
export async function createManagementAccount({
  username,
  full_name,
  password,
  role,
  location_ids
}) {
  const { data, error } = await supabase.functions.invoke(
    'create-management-account',
    {
      body: {
        username,
        full_name,
        password,
        role,
        location_ids
      }
    }
  );

  if (error) throw error;
  if (data?.error) throw new Error(data.error);

  return data;
}

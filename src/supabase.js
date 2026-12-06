
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = 'https://orkttckinqcmznmkdszs.supabase.co/rest/v1/';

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

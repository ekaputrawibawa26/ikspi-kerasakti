import { createClient } from '@supabase/supabase-js';

// Isi dua nilai ini dari Supabase > Project Settings > API.
// Gunakan anon/public key, JANGAN pernah memasukkan service_role key ke frontend.
const SUPABASE_URL = 'https://orkttckinqcmznmkdszs.supabase.co/rest/v1/';
const SUPABASE_ANON_KEY = 'sb_publishable_0tVN4bzHTLbpzFNuujl91w_S4zZzQrz';

export const isConfigured = SUPABASE_URL.startsWith('https://') &&
  !SUPABASE_URL.includes('ISI_') && !SUPABASE_ANON_KEY.includes('ISI_');
export const supabase = isConfigured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
export const usernameToInternalEmail = username => `${username.trim().toLowerCase()}@ikspi.local`;

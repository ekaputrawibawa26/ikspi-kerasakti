
import { createClient } from '@supabase/supabase-js';

// Konfigurasi Supabase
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

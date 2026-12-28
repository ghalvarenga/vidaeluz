import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const SUPABASE_URL = 'https://nghizfjvsgoxznvdnlud.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_LM-_iaKNXvd7IaCRxZhEXQ_SF2NJwA5';

export const supabase = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    flowType: 'pkce'
  }
});

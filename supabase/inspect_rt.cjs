const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

const env = fs.readFileSync('.env', 'utf-8');
const url = env.match(/VITE_SUPABASE_URL="([^"]+)"/)?.[1];
const key = env.match(/VITE_SUPABASE_PUBLISHABLE_KEY="([^"]+)"/)?.[1];

const sb = createClient(url, key);

async function check() {
  const { data, error } = await sb.from('report_types').select('*').limit(5);
  console.log('report_types sample:', data, error);
}

check();


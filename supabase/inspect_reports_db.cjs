const { createClient } = require('@supabase/supabase-js');
const fs = require('fs');

const env = fs.readFileSync('.env', 'utf-8');
const url = env.match(/VITE_SUPABASE_URL="([^"]+)"/)?.[1];
const key = env.match(/VITE_SUPABASE_PUBLISHABLE_KEY="([^"]+)"/)?.[1];

const sb = createClient(url, key);

async function inspect() {
  const { data: reports, error } = await sb
    .from('reports')
    .select('id, title, status, structure_id, employee_id, recipient_id, recipient_employee_id, submitted_at, created_at');

  console.log('Error:', error);
  console.log('Total reports:', reports?.length);
  if (reports && reports.length > 0) {
    reports.forEach(r => {
      console.log(`[Report ${r.id}] title="${r.title}", status=${r.status}, structure_id=${r.structure_id}, employee_id=${r.employee_id}, recipient_id=${r.recipient_id}`);
    });
  }

  const { data: rr, error: rrErr } = await sb
    .from('report_recipients')
    .select('*');
  console.log('Report recipients error:', rrErr);
  console.log('Total report_recipients:', rr?.length);
  if (rr && rr.length > 0) {
    rr.forEach(row => console.log(row));
  }
}

inspect();


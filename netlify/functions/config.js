// Gives the browser the two PUBLIC values it needs. The anon key is public by design:
// what it can reach is limited by the database security rules (RLS), not by hiding the key.
const { json, SB, ANON } = require('./_lib');
exports.handler = async () => {
  if (!SB || !ANON) return json(500, { error: 'The site is not configured yet (SUPABASE_URL / SUPABASE_ANON_KEY).' });
  return json(200, { url: SB, anon: ANON }, { 'Cache-Control': 'public, max-age=300' });
};

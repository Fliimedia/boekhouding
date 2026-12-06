// Kiest de database. Het nieuwe project (Supabase-org "Flii media") wordt via
// Vercel gekoppeld met prefix NIEUW_. Met BOEKHOUDING_DB=nieuw gebruikt de hele
// app dat project; anders blijft het oude project in gebruik.

const oudUrl = process.env.SUPABASE_URL;
const oudKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_API_KEY || process.env.SUPABASE_KEY;
const nieuwUrl = process.env.NIEUW_SUPABASE_URL;
const nieuwKey = process.env.NIEUW_SUPABASE_SERVICE_ROLE_KEY || process.env.NIEUW_SUPABASE_SECRET_KEY;

export const oud = { url: oudUrl, key: oudKey };
export const nieuw = { url: nieuwUrl, key: nieuwKey };
export const actief = process.env.BOEKHOUDING_DB === 'nieuw' && nieuwUrl && nieuwKey ? 'nieuw' : 'oud';

if (actief === 'nieuw') {
  process.env.SUPABASE_URL = nieuwUrl;
  process.env.SUPABASE_SERVICE_KEY = nieuwKey;
}

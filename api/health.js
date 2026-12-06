// Server-side health check. Test de databaseverbinding en telt de kern-tabellen.
// De Supabase keys staan alleen hier (server-side), nooit in de client.
// Vereiste env vars op Vercel: SUPABASE_URL, SUPABASE_SERVICE_KEY
//
// Verhuizing: GET /api/health?migreer=tabellen  kopieert alle tabellen van oud naar nieuw
//             GET /api/health?migreer=opslag    kopieert de bronbestanden (hervatbaar)

import { createClient } from '@supabase/supabase-js';
import { magErin } from '../lib/auth.js';
import { oud, nieuw, actief } from '../lib/env.js';

export const maxDuration = 300;

const TABELLEN = [
  ['entiteiten', 'id'], ['bunq_context', 'entity_id'], ['app_state', 'sleutel'],
  ['transacties', 'id'], ['facturen', 'id'], ['koppelingen', 'id'],
];

async function kopieerTabellen(van, naar) {
  const uit = {};
  for (const [tabel, sleutel] of TABELLEN) {
    let n = 0;
    for (let start = 0; ; start += 1000) {
      const { data, error } = await van.from(tabel).select('*').order(sleutel).range(start, start + 999);
      if (error) throw new Error(`${tabel} lezen: ${error.message}`);
      if (!data || !data.length) break;
      const { error: e2 } = await naar.from(tabel).upsert(data, { onConflict: sleutel });
      if (e2) throw new Error(`${tabel} schrijven: ${e2.message}`);
      n += data.length;
      if (data.length < 1000) break;
    }
    uit[tabel] = n;
  }
  return uit;
}

// Alle bestandspaden in een bucket, inclusief submappen.
async function allePaden(client, map = '') {
  const paden = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from('facturen').list(map, { limit: 1000, offset });
    if (error) throw new Error(`lijst ${map || '/'}: ${error.message}`);
    for (const it of data || []) {
      const pad = map ? `${map}/${it.name}` : it.name;
      if (it.id === null) paden.push(...await allePaden(client, pad));
      else paden.push(pad);
    }
    if (!data || data.length < 1000) break;
  }
  return paden;
}

async function kopieerOpslag(van, naar, start) {
  const bron = await allePaden(van);
  const al = new Set(await allePaden(naar));
  const todo = bron.filter((p) => !al.has(p));
  let gekopieerd = 0;
  const fouten = [];
  for (const pad of todo) {
    if (Date.now() - start > 240000) break;
    const { data: blob, error } = await van.storage.from('facturen').download(pad);
    if (error) { fouten.push(`${pad}: ${error.message}`); continue; }
    const bytes = Buffer.from(await blob.arrayBuffer());
    const { error: e2 } = await naar.storage.from('facturen')
      .upload(pad, bytes, { contentType: blob.type || 'application/pdf', upsert: true });
    if (e2) { fouten.push(`${pad}: ${e2.message}`); continue; }
    gekopieerd += 1;
  }
  return { totaal: bron.length, al_aanwezig: al.size, gekopieerd, resterend: todo.length - gekopieerd - fouten.length, fouten: fouten.slice(0, 20) };
}

export default async function handler(req, res) {
  if (!magErin(req, res)) return;

  if (req.query?.migreer) {
    if (!oud.url || !oud.key) return res.status(500).json({ ok: false, reden: 'Oude database niet ingesteld' });
    if (!nieuw.url || !nieuw.key) return res.status(500).json({ ok: false, reden: 'Nieuwe database (NIEUW_) nog niet gekoppeld' });
    if (actief === 'nieuw') return res.status(400).json({ ok: false, reden: 'De app draait al op de nieuwe database' });
    const van = createClient(oud.url, oud.key);
    const naar = createClient(nieuw.url, nieuw.key);
    const start = Date.now();
    try {
      if (req.query.migreer === 'tabellen') return res.status(200).json({ ok: true, rijen: await kopieerTabellen(van, naar) });
      if (req.query.migreer === 'opslag') return res.status(200).json({ ok: true, ...await kopieerOpslag(van, naar, start) });
      return res.status(400).json({ ok: false, reden: 'migreer=tabellen of migreer=opslag' });
    } catch (e) {
      return res.status(200).json({ ok: false, reden: String(e.message || e) });
    }
  }

  const url = process.env.SUPABASE_URL;
  const key = (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_API_KEY || process.env.SUPABASE_KEY);

  if (!url || !key) {
    return res.status(500).json({
      ok: false,
      reden: 'SUPABASE_URL of SUPABASE_SERVICE_KEY ontbreekt in de omgeving',
    });
  }

  try {
    const supabase = createClient(url, key);
    const tabellen = ['entiteiten', 'facturen', 'transacties', 'koppelingen'];
    const tellingen = {};

    for (const tabel of tabellen) {
      const { count, error } = await supabase
        .from(tabel)
        .select('*', { count: 'exact', head: true });
      if (error) {
        return res.status(500).json({ ok: false, tabel, reden: error.message });
      }
      tellingen[tabel] = count ?? 0;
    }

    return res.status(200).json({ ok: true, verbonden: true, database: actief, tellingen });
  } catch (err) {
    return res.status(500).json({ ok: false, reden: String(err) });
  }
}

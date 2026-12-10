// bracket/songs.js
// Pure helpers for the Song of the Month bracket (no database, no Express).

import crypto from 'node:crypto';

export const SIZES = [4, 8, 16];
export const DAY_MS = 24 * 60 * 60 * 1000;

// control chars, zero-width and bidi-override characters (can be used to spoof what shows on the billboard)
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;

export function cleanText(value, max = 100) {
  if (typeof value !== 'string') return '';
  return value.normalize('NFC').replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, max);
}

const fold = (s) =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '') // accents
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^\p{L}\p{N}\s]/gu, '') // punctuation / emoji
    .replace(/\s+/g, ' ')
    .trim();

// Same song typed differently ("Mr. Brightside" / "mr brightside") gets the same key.
export function normalizeKey(title, artist) {
  return `${fold(title)}|${fold(artist)}`;
}

export function validateSong(input) {
  const title = cleanText(input?.title);
  const artist = cleanText(input?.artist);
  if (!title || !artist) return { ok: false, error: 'Please enter both a song title and an artist.' };
  if (/https?:\/\/|www\./i.test(`${title} ${artist}`)) return { ok: false, error: 'Please enter the song title and artist only, without links.' };
  const [t, a] = normalizeKey(title, artist).split('|');
  if (!t || !a) return { ok: false, error: 'The title and artist need to include letters or numbers.' };
  return { ok: true, title, artist, norm: `${t}|${a}` };
}

export const label = (e) => `${e.title} – ${e.artist}`;

// ---- identifying voters ----------------------------------------------------

// Azure App Service can send "1.2.3.4:51234" in X-Forwarded-For; the port changes per connection.
export function clientIp(req) {
  const xff = req.headers?.['x-forwarded-for'];
  let ip = (typeof xff === 'string' ? xff.split(',')[0] : '').trim() || req.socket?.remoteAddress || 'unknown';
  if (ip.startsWith('[')) ip = ip.slice(1, ip.indexOf(']'));
  else if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) ip = ip.replace(/:\d+$/, '');
  return ip;
}

// Many students share one campus IP, so prefer a per-browser id when the page sends one.
export function voterKey(req) {
  const h = req.headers?.['x-voter-id'];
  if (typeof h === 'string' && /^[A-Za-z0-9_-]{16,64}$/.test(h)) return `v:${h}`;
  return `ip:${clientIp(req)}`;
}

// Never store raw IPs / ids: store a salted hash instead.
export function hashKey(key, salt = '') {
  return crypto.createHash('sha256').update(`${salt}|${key}`).digest('hex').slice(0, 24);
}

// ---- bracket math ------------------------------------------------------------

// Standard seeding so the top seeds meet late: size 8 -> seeds [1,8,4,5,2,7,3,6]
export function seedOrder(n) {
  let order = [1];
  while (order.length < n) {
    const next = order.length * 2 + 1;
    order = order.flatMap((s) => [s, next - s]);
  }
  return order;
}

export const totalRounds = (size) => Math.log2(size);

function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Votes decide. A tie goes to the song more students nominated; if still tied, a
// deterministic coin flip (so asking twice never gives a different answer).
export function decideMatchup(m, seed) {
  const [a, b] = m.votes;
  if (a !== b) return { winner: a > b ? 0 : 1, decidedBy: 'votes' };
  const [na, nb] = m.entries.map((e) => e.nominations ?? 0);
  if (na !== nb) return { winner: na > nb ? 0 : 1, decidedBy: 'nominations' };
  return { winner: fnv(`${seed}|${m.entries[0].id}|${m.entries[1].id}`) % 2, decidedBy: 'coinflip' };
}

export function pairUp(entries) {
  const out = [];
  for (let i = 0; i < entries.length; i += 2) out.push({ entries: [entries[i], entries[i + 1]], votes: [0, 0], voters: [] });
  return out;
}

export function resolveChoice(matchup, choice) {
  if (typeof choice === 'number' && Number.isInteger(choice)) return choice === 0 || choice === 1 ? choice : -1;
  if (typeof choice !== 'string') return -1;
  return matchup.entries.findIndex((e) => e.id === choice || label(e) === choice);
}

// ---- API output --------------------------------------------------------------

// Keeps the old shape ({ pair: [name, name], votes: { name: n } }) so existing pages keep working,
// and adds richer fields. Never exposes the voters list.
export function serializeBracket(b, key = null) {
  const roundEndsAt = new Date(new Date(b.roundStart).getTime() + b.roundDays * DAY_MS).toISOString();
  return {
    _id: String(b._id),
    status: b.status,
    topic: b.topic,
    currentRound: b.currentRound,
    totalRounds: b.totalRounds,
    roundName: roundName(b.totalRounds, b.currentRound),
    roundStart: new Date(b.roundStart).toISOString(),
    roundEndsAt,
    tournamentEnded: b.status === 'ended',
    matchups: (b.matchups ?? []).map((m) => {
      let [la, lb] = m.entries.map(label);
      if (la === lb) { la += ' (1)'; lb += ' (2)'; }
      return {
        pair: [la, lb],
        votes: { [la]: m.votes[0], [lb]: m.votes[1] },
        entries: m.entries.map(({ id, title, artist }) => ({ id, title, artist })),
        voteCounts: m.votes,
        myChoice: key ? (m.voters.includes(`${key}:0`) ? 0 : m.voters.includes(`${key}:1`) ? 1 : null) : null,
      };
    }),
    history: (b.history ?? []).map((h) => ({
      round: h.round,
      roundName: roundName(b.totalRounds, h.round),
      results: h.results.map((r) => ({ entries: r.entries.map(({ id, title, artist }) => ({ id, title, artist })), votes: r.votes, winner: r.winner, decidedBy: r.decidedBy })),
    })),
    winner: b.winner ? { id: b.winner.id, title: b.winner.title, artist: b.winner.artist, label: label(b.winner) } : null,
  };
}

export function roundName(total, round) {
  const left = total - round; // 1 = final
  return left === 1 ? 'Final' : left === 2 ? 'Semifinals' : left === 3 ? 'Quarterfinals' : `Round ${round + 1}`;
}

export function monthTitle(date = new Date()) {
  const m = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'America/Chicago' }).format(date);
  return `Song of the Month: ${m}`;
}

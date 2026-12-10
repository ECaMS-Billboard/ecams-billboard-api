// bracket/service.js
// Database logic for the Song of the Month bracket.
//
// Lifecycle
//   1. Students nominate songs (moderated: an admin approves each one). Nominating
//      the same song again raises its count, once per person.
//   2. A bracket starts from the top-voted approved songs (admin button, or
//      automatically when enough songs are approved). Seeds follow nomination count.
//   3. Each round is open for `roundDays` (default 7). When it ends, winners advance.
//      A round nobody voted in is extended instead of decided.
//   4. The final winner is saved; leftover approved songs carry over to next month.
//
// Rounds advance lazily (whenever someone loads the bracket or votes), so it keeps
// working when the App Service process has been idle.

import mongoose from 'mongoose';
import {
  DAY_MS, SIZES, cleanText, decideMatchup, hashKey, label, monthTitle, pairUp, resolveChoice,
  seedOrder, serializeBracket, totalRounds, validateSong,
} from './songs.js';

const { Schema } = mongoose;

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    Object.assign(this, extra);
  }
}

// ---------- models (default connection, like the old bracket) ----------

const entrySchema = new Schema({ id: String, title: String, artist: String, nominations: { type: Number, default: 0 } }, { _id: false });
const matchupSchema = new Schema(
  { entries: [entrySchema], votes: { type: [Number], default: () => [0, 0] }, voters: { type: [String], default: () => [] } },
  { _id: false }
);
const resultSchema = new Schema({ entries: [entrySchema], votes: [Number], winner: Number, decidedBy: String }, { _id: false });

const bracketSchema = new Schema(
  {
    topic: String,
    status: { type: String, default: 'voting' }, // 'voting' | 'ended' | 'cancelled'
    size: Number,
    totalRounds: Number,
    roundDays: { type: Number, default: 7 },
    currentRound: { type: Number, default: 0 },
    roundStart: { type: Date, default: Date.now },
    extensions: { type: Number, default: 0 },
    matchups: [matchupSchema],
    history: [{ round: Number, results: [resultSchema] }],
    winner: entrySchema,
    startedAt: Date,
    startedBy: String,
    endedAt: Date,
  },
  { minimize: false }
);
// Only one bracket can be open at a time, even if two admins click Start together.
bracketSchema.index({ status: 1 }, { unique: true, partialFilterExpression: { status: 'voting' } });

const nominationSchema = new Schema(
  {
    norm: { type: String, unique: true },
    title: String,
    artist: String,
    status: { type: String, default: 'pending' }, // 'pending' | 'approved' | 'declined'
    nominators: { type: [String], default: () => [] }, // salted hashes, never raw ids/IPs
    createdAt: Date,
    reviewedBy: String,
    reviewedAt: Date,
    usedIn: { type: String, default: null },
  },
  { minimize: false }
);

const Bracket = mongoose.models.SongBracket || mongoose.model('SongBracket', bracketSchema, 'SongBrackets');
const Nomination = mongoose.models.SongNomination || mongoose.model('SongNomination', nominationSchema, 'SongNominations');

export const _models = { Bracket, Nomination };

const plain = (d) => (d && typeof d.toObject === 'function' ? d.toObject() : d);
const salt = () => process.env.SESSION_SECRET || 'ecams-song-bracket';
const kh = (key) => hashKey(key, salt());
const REVIEW_STATUSES = ['pending', 'approved', 'declined'];
const rank = (list) =>
  [...list].sort((a, b) => b.nominators.length - a.nominators.length || new Date(a.createdAt) - new Date(b.createdAt) || String(a._id).localeCompare(String(b._id)));

// ---------- nominations ----------

async function upsertNomination(v, update) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await Nomination.updateOne({ norm: v.norm }, update, { upsert: true });
    } catch (e) {
      if (e.code !== 11000 || attempt === 1) throw e; // two people nominated the same new song at once: retry
    }
  }
  return null;
}

// Public. The reply is identical whether the song is new, a duplicate or was declined,
// so nobody can probe which songs were rejected.
export async function nominate(key, input, { now = Date.now() } = {}) {
  const v = validateSong(input);
  if (!v.ok) throw new HttpError(400, v.error);
  await upsertNomination(v, {
    $setOnInsert: { norm: v.norm, title: v.title, artist: v.artist, status: 'pending', createdAt: new Date(now), usedIn: null },
    $addToSet: { nominators: kh(key) },
  });
  return { message: 'Thanks! Your suggestion will show up once it has been approved.' };
}

// Admin: add a song straight to the approved pool.
export async function addApprovedSong(input, by, { now = Date.now() } = {}) {
  const v = validateSong(input);
  if (!v.ok) throw new HttpError(400, v.error);
  await upsertNomination(v, {
    $setOnInsert: { norm: v.norm, title: v.title, artist: v.artist, createdAt: new Date(now), usedIn: null },
    $set: { status: 'approved', reviewedBy: by ?? null, reviewedAt: new Date(now) },
    $addToSet: { nominators: kh(`admin:${by ?? 'unknown'}`) },
  });
  return { title: v.title, artist: v.artist };
}

export async function listNominations(status) {
  const q = REVIEW_STATUSES.includes(status) ? { status } : {};
  const docs = await Nomination.find(q).lean();
  return rank(docs).map((d) => ({
    id: String(d._id), title: d.title, artist: d.artist, status: d.status, count: d.nominators.length,
    createdAt: d.createdAt, used: Boolean(d.usedIn),
  }));
}

export async function reviewNomination(id, status, by, { now = Date.now() } = {}) {
  if (!REVIEW_STATUSES.includes(status)) throw new HttpError(400, 'Status must be pending, approved or declined.');
  const updated = await Nomination.findOneAndUpdate(
    { _id: id, usedIn: null },
    { $set: { status, reviewedBy: by ?? null, reviewedAt: new Date(now) } },
    { new: true }
  );
  if (updated) return { id: String(id), status };
  const exists = await Nomination.findOne({ _id: id }).lean();
  if (!exists) throw new HttpError(404, 'Song not found.');
  throw new HttpError(409, 'That song is in a bracket and can’t be changed.');
}

// ---------- bracket lifecycle ----------

export async function startBracket({ ids, size = 8, roundDays = 7, by = null, now = Date.now() } = {}) {
  if (!Number.isInteger(roundDays) || roundDays < 1 || roundDays > 14) throw new HttpError(400, 'Round length must be 1 to 14 days.');
  if (await Bracket.findOne({ status: 'voting' }).lean()) throw new HttpError(409, 'A bracket is already running. Reset it first to start a new one.');

  const pool = await Nomination.find({ status: 'approved', usedIn: null }).lean();
  let chosen;
  if (Array.isArray(ids) && ids.length) {
    if (new Set(ids.map(String)).size !== ids.length) throw new HttpError(400, 'The same song was selected twice.');
    if (!SIZES.includes(ids.length)) throw new HttpError(400, `Pick ${SIZES.join(', ')} or more songs (a power of two). You picked ${ids.length}.`);
    const byId = new Map(pool.map((p) => [String(p._id), p]));
    chosen = ids.map((id) => byId.get(String(id)));
    if (chosen.some((c) => !c)) throw new HttpError(400, 'One or more songs are not approved or are already in a bracket.');
    size = ids.length;
  } else {
    if (!SIZES.includes(size)) throw new HttpError(400, `Size must be ${SIZES.join(', ')}.`);
    const ranked = rank(pool);
    if (ranked.length < size) throw new HttpError(409, `Need ${size} approved songs to start (there are ${ranked.length}).`, { needed: size, approved: ranked.length });
    chosen = ranked.slice(0, size);
  }

  const seeds = rank(chosen); // seed 1 = most nominated
  const entries = seedOrder(size).map((s) => {
    const p = seeds[s - 1];
    return { id: String(p._id), title: p.title, artist: p.artist, nominations: p.nominators.length };
  });

  let created;
  try {
    created = await Bracket.create({
      topic: monthTitle(new Date(now)), status: 'voting', size, totalRounds: totalRounds(size), roundDays, currentRound: 0,
      roundStart: new Date(now), matchups: pairUp(entries), history: [], startedAt: new Date(now), startedBy: by,
    });
  } catch (e) {
    if (e.code === 11000) throw new HttpError(409, 'A bracket is already running.');
    throw e;
  }
  const bracket = plain(created);
  await Nomination.updateMany({ _id: { $in: chosen.map((c) => c._id) } }, { $set: { usedIn: String(bracket._id) } });
  return bracket;
}

const totalVotes = (b) => b.matchups.reduce((n, m) => n + m.votes[0] + m.votes[1], 0);

// Close the current round if it is over. Safe to call from many requests at once.
async function advanceIfDue(b, now, { force = false } = {}) {
  const due = new Date(b.roundStart).getTime() + b.roundDays * DAY_MS;
  if (!force && now < due) return b;

  if (!force && totalVotes(b) === 0) {
    // Nobody has voted yet: give people another round instead of deciding by coin flip.
    await Bracket.updateOne({ _id: b._id, status: 'voting', currentRound: b.currentRound }, { $set: { roundStart: new Date(now) }, $inc: { extensions: 1 } });
    return plain(await Bracket.findOne({ status: 'voting' }).lean());
  }

  const seed = `${b._id}:${b.currentRound}`;
  const results = b.matchups.map((m) => ({ entries: m.entries, votes: m.votes, ...decideMatchup(m, seed) }));
  const winners = results.map((r) => r.entries[r.winner]);
  const history = { round: b.currentRound, results };
  const guard = { _id: b._id, status: 'voting', currentRound: b.currentRound };

  let moved;
  if (winners.length === 1) {
    moved = await Bracket.findOneAndUpdate(guard, { $set: { status: 'ended', endedAt: new Date(now), winner: winners[0], matchups: [] }, $push: { history } }, { new: true });
  } else {
    // Keep the weekly schedule if we are only slightly late; otherwise start the clock now.
    const late = now - due;
    const nextStart = late < b.roundDays * DAY_MS ? due : now;
    moved = await Bracket.findOneAndUpdate(
      guard,
      { $set: { matchups: pairUp(winners), roundStart: new Date(force ? now : nextStart) }, $inc: { currentRound: 1 }, $push: { history } },
      { new: true }
    );
  }
  if (moved) return moved.status === 'ended' ? null : plain(moved);
  return plain(await Bracket.findOne({ status: 'voting' }).lean()); // another request advanced it first
}

async function autoStart(now) {
  if (process.env.SONG_BRACKET_AUTOSTART === '0') return null;
  // After an admin cancels a bracket, stay quiet until an admin starts the next one.
  const latest = plain(await Bracket.findOne({}).sort({ startedAt: -1 }).lean());
  if (latest?.status === 'cancelled') return null;
  try {
    return await startBracket({ now, by: 'auto' });
  } catch (e) {
    if (e instanceof HttpError && (e.status === 409 || e.status === 400)) return null;
    throw e;
  }
}

export async function getCurrentBracket(now = Date.now()) {
  let b = plain(await Bracket.findOne({ status: 'voting' }).lean());
  if (b) b = await advanceIfDue(b, now);
  if (!b) b = await autoStart(now);
  return b ?? null;
}

export async function forceAdvance(now = Date.now()) {
  const b = plain(await Bracket.findOne({ status: 'voting' }).lean());
  if (!b) throw new HttpError(404, 'There is no bracket running.');
  return advanceIfDue(b, now, { force: true });
}

export async function resetBracket({ now = Date.now() } = {}) {
  const b = plain(await Bracket.findOne({ status: 'voting' }).lean());
  if (!b) return { message: 'No bracket was running.' };
  // Keep the record (status "cancelled") rather than deleting it, and release its songs.
  await Bracket.updateOne({ _id: b._id, status: 'voting' }, { $set: { status: 'cancelled', endedAt: new Date(now) } });
  await Nomination.updateMany({ usedIn: String(b._id) }, { $set: { usedIn: null } });
  return { message: 'Bracket cancelled. Its songs are back in the approved pool. Start a new bracket when you are ready.' };
}

// ---------- public reads ----------

async function lastWinner() {
  const w = plain(await Bracket.findOne({ status: 'ended' }).sort({ endedAt: -1 }).lean());
  return w ? { topic: w.topic, title: w.winner.title, artist: w.winner.artist, label: label(w.winner), completedAt: w.endedAt } : null;
}

export async function getPublicState(key, now = Date.now()) {
  const b = await getCurrentBracket(now);
  const lw = await lastWinner();
  if (b) return { ...serializeBracket(b, kh(key)), lastWinner: lw };
  const approved = (await Nomination.find({ status: 'approved', usedIn: null }).lean()).length;
  return {
    status: 'nominating', topic: 'Song of the Month', currentRound: 0, tournamentEnded: false, matchups: [],
    approved, needed: 8, lastWinner: lw,
  };
}

export async function getWinners(limit = 24) {
  const docs = await Bracket.find({ status: 'ended' }).sort({ endedAt: -1 }).limit(limit).lean();
  return docs.map((d) => ({ topic: d.topic, winner: label(d.winner), title: d.winner.title, artist: d.winner.artist, completedAt: d.endedAt }));
}

// ---------- voting ----------

export async function vote(key, { matchupIndex, choice }, now = Date.now()) {
  const b = await getCurrentBracket(now);
  if (!b) throw new HttpError(404, 'No bracket is open for voting right now.');
  const i = matchupIndex;
  const m = Number.isInteger(i) ? b.matchups[i] : undefined;
  if (!m) throw new HttpError(400, 'Invalid vote');
  const c = resolveChoice(m, choice);
  if (c < 0) throw new HttpError(400, 'Invalid vote');

  const k = kh(key);
  // One atomic update: counts the vote only if this voter has not voted in this matchup of this round.
  const r = await Bracket.updateOne(
    { _id: b._id, status: 'voting', currentRound: b.currentRound, [`matchups.${i}.voters`]: { $nin: [`${k}:0`, `${k}:1`] } },
    { $inc: { [`matchups.${i}.votes.${c}`]: 1 }, $push: { [`matchups.${i}.voters`]: `${k}:${c}` } }
  );
  if (!r.modifiedCount) {
    const fresh = plain(await Bracket.findOne({ _id: b._id }).lean());
    const already = fresh?.currentRound === b.currentRound && fresh.matchups?.[i]?.voters.some((v) => v.startsWith(`${k}:`));
    if (already) throw new HttpError(403, 'You already voted');
    throw new HttpError(409, 'The round just changed. Please refresh and vote again.');
  }
  return serializeBracket(plain(await Bracket.findOne({ _id: b._id }).lean()), k);
}

export const _internals = { kh, cleanText };

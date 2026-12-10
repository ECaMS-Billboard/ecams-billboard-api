// routes/songBracket.js
// Song of the Month bracket. Mounted in index.js at /api/bracket, keeping the paths the
// old flower bracket used (GET /, PUT /vote, GET /winners, POST /advance, DELETE /reset).
//
//   public   GET    /api/bracket                       current bracket (or "nominating" state)
//            GET    /api/bracket/winners               past Song of the Month winners
//            PUT    /api/bracket/vote                  { matchupIndex, choice }
//            POST   /api/bracket/songs/nominate        { title, artist }
//   admin    GET    /api/bracket/songs/nominations?status=pending|approved|declined
//            PUT    /api/bracket/songs/nominations/:id { status }
//            POST   /api/bracket/songs                 { title, artist }   add straight to approved
//            POST   /api/bracket/start                 { ids?, size?, roundDays? }
//            POST   /api/bracket/advance               close the current round now
//            DELETE /api/bracket/reset                 cancel the running bracket

import express from 'express';
import { voterKey, clientIp } from '../bracket/songs.js';
import * as svc from '../bracket/service.js';

// tiny in-memory limiter (per process). Good enough to stop casual spamming.
function limiter({ windowMs, max, keyOf }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, windowMs).unref();
  return (req, res, next) => {
    const k = keyOf(req);
    const now = Date.now();
    const h = hits.get(k) ?? { n: 0, reset: now + windowMs };
    if (h.reset <= now) { h.n = 0; h.reset = now + windowMs; }
    h.n += 1;
    hits.set(k, h);
    if (h.n > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please try again in a little while.' });
    }
    return next();
  };
}

// Unlike the page-level isAuthenticated (which redirects to Google), API calls need JSON.
function requireAdmin(req, res, next) {
  if (req.isAuthenticated && req.isAuthenticated()) return next();
  return res.status(401).json({ error: 'Please sign in with an authorized account.' });
}
const adminEmail = (req) => req.user?.emails?.[0]?.value ?? null;
const validId = (id) => /^[a-f0-9]{24}$/i.test(String(id));

export function createSongBracketRouter() {
  const router = express.Router();

  const handle = (fn) => async (req, res) => {
    try {
      const out = await fn(req, res);
      if (out !== undefined && !res.headersSent) res.json(out);
    } catch (err) {
      if (err instanceof svc.HttpError) {
        const { status, message, needed, approved } = err;
        return res.status(status).json({ error: message, ...(needed ? { needed, approved } : {}) });
      }
      console.error('[song-bracket]', req.method, req.path, err);
      return res.status(500).json({ error: 'Something went wrong. Please try again.' });
    }
  };

  // ---- public ----
  router.get('/', handle((req) => svc.getPublicState(voterKey(req))));
  router.get('/winners', handle(() => svc.getWinners()));

  router.put(
    '/vote',
    limiter({ windowMs: 60_000, max: 60, keyOf: (req) => `vote:${clientIp(req)}` }),
    handle((req) => svc.vote(voterKey(req), { matchupIndex: req.body?.matchupIndex, choice: req.body?.choice }))
  );

  router.post(
    '/songs/nominate',
    limiter({ windowMs: 60 * 60_000, max: 20, keyOf: (req) => `nom:${clientIp(req)}` }),
    limiter({ windowMs: 60 * 60_000, max: 5, keyOf: (req) => `nom:${voterKey(req)}` }),
    handle((req) => svc.nominate(voterKey(req), { title: req.body?.title, artist: req.body?.artist }))
  );

  // ---- admin ----
  router.get('/songs/nominations', requireAdmin, handle((req) => svc.listNominations(req.query.status)));

  router.put('/songs/nominations/:id', requireAdmin, handle((req) => {
    if (!validId(req.params.id)) throw new svc.HttpError(400, 'Invalid song id.');
    return svc.reviewNomination(req.params.id, req.body?.status, adminEmail(req));
  }));

  router.post('/songs', requireAdmin, handle((req) => svc.addApprovedSong({ title: req.body?.title, artist: req.body?.artist }, adminEmail(req))));

  router.post('/start', requireAdmin, handle(async (req) => {
    const { ids, size, roundDays } = req.body ?? {};
    if (ids !== undefined && (!Array.isArray(ids) || !ids.every(validId))) throw new svc.HttpError(400, 'Invalid song selection.');
    await svc.startBracket({ ids, size: size === undefined ? undefined : Number(size), roundDays: roundDays === undefined ? undefined : Number(roundDays), by: adminEmail(req) });
    return svc.getPublicState(voterKey(req));
  }));

  router.post('/advance', requireAdmin, handle(async (req) => {
    await svc.forceAdvance();
    return svc.getPublicState(voterKey(req));
  }));

  router.delete('/reset', requireAdmin, handle(() => svc.resetBracket()));

  return router;
}

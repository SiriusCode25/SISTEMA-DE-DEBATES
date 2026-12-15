import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import express, { Router } from 'express';
import {
  applyPointsDelta,
  getNextCourtroomStep,
  isUserOnline,
  LEGAL_BRANCHES,
  normalizeUsername,
  validatePassword,
  validateUsername,
  type GameSettings,
  type LegalBranch,
} from '../src/shared/rules';
import {
  clearSessionCookie,
  requireAdmin,
  requireAuth,
  setSessionCookie,
  signSessionToken,
  verifySessionToken,
  type AuthenticatedRequest,
} from './auth';
import { db } from './db';
import {
  evaluateTacticalSkill,
  generateFinalVerdict,
  generateJudgeFlashQuestion,
  generateUniquePeruvianCase,
  type PeruvianCaseData,
} from './gemini';

export const apiRouter = Router();

const AUDIO_DIR = path.resolve(process.cwd(), 'data', 'audio');
if (!fs.existsSync(AUDIO_DIR)) {
  fs.mkdirSync(AUDIO_DIR, { recursive: true });
}

type AudioStageKey = 'narration' | 'debate' | 'verdict';

const AUDIO_MIME_MAP: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  webm: 'audio/webm',
};

function detectValidAudioFormat(
  buf: Buffer,
  contentType: string
): { ext: 'mp3' | 'wav' | 'ogg' | 'm4a' | 'webm'; mime: string } | null {
  if (buf.length < 12) return null;
  // WAV: RIFF....WAVE
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WAVE') {
    return { ext: 'wav', mime: 'audio/wav' };
  }
  // OGG: OggS
  if (buf.subarray(0, 4).toString('ascii') === 'OggS') {
    return { ext: 'ogg', mime: 'audio/ogg' };
  }
  // MP3: ID3 tag or MPEG sync frame in first 64 bytes
  if (buf.subarray(0, 3).toString('ascii') === 'ID3') {
    return { ext: 'mp3', mime: 'audio/mpeg' };
  }
  // M4A / MP4 audio: ....ftyp
  if (buf.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { ext: 'm4a', mime: 'audio/mp4' };
  }
  // WebM / Matroska: 1A 45 DF A3
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'audio/webm' };
  }
  // Raw MPEG frame sync (0xFF followed by 0xE0+) when browser reports audio/mpeg
  if (contentType.includes('mpeg') || contentType.includes('mp3')) {
    const scanLimit = Math.min(buf.length - 1, 64);
    for (let i = 0; i < scanLimit; i++) {
      if (buf[i] === 0xff && (buf[i + 1] & 0xe0) === 0xe0) {
        return { ext: 'mp3', mime: 'audio/mpeg' };
      }
    }
  }
  return null;
}

function deleteAudioFileByUrl(url: string | null | undefined): void {
  if (!url || !url.startsWith('/api/audio/')) return;
  const fname = url.slice('/api/audio/'.length);
  if (!/^track_(narration|debate|verdict)_\d+_[a-f0-9]+\.(mp3|wav|ogg|m4a|webm)$/.test(fname)) {
    return;
  }
  const resolved = path.resolve(AUDIO_DIR, fname);
  if (!resolved.startsWith(AUDIO_DIR + path.sep)) return;
  try {
    if (fs.existsSync(resolved)) {
      fs.unlinkSync(resolved);
    }
  } catch {
    // Ignore cleanup errors
  }
}

const matchLocks = new Map<number, Promise<void>>();

async function withMatchLock<T>(matchId: number, fn: () => Promise<T>): Promise<T> {
  const previous = matchLocks.get(matchId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  matchLocks.set(matchId, previous.then(() => current));
  await previous;
  try {
    return await fn();
  } finally {
    release();
    if (matchLocks.get(matchId) === current) {
      matchLocks.delete(matchId);
    }
  }
}

function getGameSettings(): GameSettings {
  return db.prepare(`SELECT * FROM game_settings WHERE id = 1`).get() as GameSettings;
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[crypto.randomInt(0, chars.length)];
  }
  return code;
}

interface MatchRow {
  id: number;
  code: string;
  mode: '1v1' | '2v2';
  legal_branch: string;
  case_title: string;
  case_json: string;
  status: 'WAITING' | 'ACTIVE' | 'DELIBERATING' | 'FINISHED';
  current_phase: number;
  current_turn_team: 'A' | 'B' | 'ALL';
  turn_step: number;
  phase_ends_at: number | null;
  winner_team: string | null;
  ai_verdict_json: string | null;
  judge_question: string | null;
  is_public: number;
  host_user_id: number | null;
  created_at: string;
}

async function finalizeVerdictForMatch(matchId: number): Promise<void> {
  const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as MatchRow | undefined;
  if (!match || match.status === 'FINISHED') return;

  const settings = getGameSettings();
  const caseData = JSON.parse(match.case_json) as PeruvianCaseData;
  const messages = db
    .prepare(
      `SELECT sender_name, team, phase, content, was_cut_off
       FROM match_messages
       WHERE match_id = ? AND team IN ('A', 'B')
       ORDER BY id ASC`
    )
    .all(matchId) as Array<{
    sender_name: string;
    team: string;
    phase: number;
    content: string;
    was_cut_off: number;
  }>;

  const verdict = await generateFinalVerdict(caseData, messages, settings.judge_strictness);

  const tx = db.transaction(() => {
    const fresh = db.prepare(`SELECT status FROM matches WHERE id = ?`).get(matchId) as
      | { status: string }
      | undefined;
    if (!fresh || fresh.status === 'FINISHED') return;

    db.prepare(
      `UPDATE matches
       SET status = 'FINISHED',
           current_phase = 6,
           current_turn_team = 'ALL',
           phase_ends_at = NULL,
           winner_team = ?,
           ai_verdict_json = ?
       WHERE id = ?`
    ).run(verdict.winner_team, JSON.stringify(verdict), matchId);

    const participants = db
      .prepare(`SELECT id, user_id, team FROM match_participants WHERE match_id = ?`)
      .all(matchId) as Array<{ id: number; user_id: number; team: string }>;

    for (const p of participants) {
      let delta = 0;
      if (verdict.winner_team === 'DRAW') {
        delta = 5;
      } else if (verdict.winner_team === p.team) {
        delta = settings.points_win;
      } else {
        delta = settings.points_loss;
      }

      const userRow = db
        .prepare(`SELECT points FROM users WHERE id = ?`)
        .get(p.user_id) as { points: number } | undefined;
      if (userRow) {
        const updated = applyPointsDelta(userRow.points, delta);
        db.prepare(`UPDATE users SET points = ?, rank_title = ? WHERE id = ?`).run(
          updated.points,
          updated.rankTitle,
          p.user_id
        );
      }
      db.prepare(`UPDATE match_participants SET points_delta = ? WHERE id = ?`).run(delta, p.id);
    }
  });

  tx();
}

async function advanceMatchStep(matchId: number, insertTimeoutNotice = false): Promise<void> {
  const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as MatchRow | undefined;
  if (!match || match.status !== 'ACTIVE') return;

  const settings = getGameSettings();

  if (insertTimeoutNotice && match.current_phase >= 2 && match.current_turn_team !== 'ALL') {
    db.prepare(
      `INSERT INTO match_messages (match_id, user_id, sender_name, team, phase, content, was_cut_off)
       VALUES (?, NULL, 'Tribunal Digital', 'JUDGE', ?, ?, 1)`
    ).run(
      matchId,
      match.current_phase,
      `[Tiempo agotado sin envío adicional del Equipo ${match.current_turn_team}]`
    );
  }

  const transition = getNextCourtroomStep(
    {
      current_phase: match.current_phase,
      current_turn_team: match.current_turn_team,
      turn_step: match.turn_step,
    },
    settings
  );

  if (transition.finishedDebate) {
    db.prepare(
      `UPDATE matches SET status = 'DELIBERATING', current_phase = 6, current_turn_team = 'ALL', phase_ends_at = NULL WHERE id = ?`
    ).run(matchId);
    await finalizeVerdictForMatch(matchId);
    return;
  }

  let judgeQuestion = match.judge_question;
  if (transition.requiresJudgeQuestion) {
    const caseData = JSON.parse(match.case_json) as PeruvianCaseData;
    const msgs = db
      .prepare(
        `SELECT sender_name, team, phase, content FROM match_messages WHERE match_id = ? AND team IN ('A', 'B') ORDER BY id ASC`
      )
      .all(matchId) as Array<{ sender_name: string; team: string; phase: number; content: string }>;

    judgeQuestion = await generateJudgeFlashQuestion(caseData, msgs, settings.judge_strictness);

    db.prepare(
      `INSERT INTO match_messages (match_id, user_id, sender_name, team, phase, content, was_cut_off)
       VALUES (?, NULL, 'Juez Supremo IA', 'JUDGE', 4, ?, 0)`
    ).run(matchId, `PREGUNTA RELÁMPAGO DEL TRIBUNAL: ${judgeQuestion}`);
  }

  const nextEndsAt = Date.now() + transition.durationSec * 1000;
  db.prepare(
    `UPDATE matches
     SET current_phase = ?,
         current_turn_team = ?,
         turn_step = ?,
         phase_ends_at = ?,
         judge_question = ?
     WHERE id = ?`
  ).run(
    transition.nextPhase,
    transition.nextTurnTeam,
    transition.nextTurnStep,
    nextEndsAt,
    judgeQuestion,
    matchId
  );
}

async function createMatchWithUniqueCase(
  creatorId: number,
  mode: '1v1' | '2v2',
  legalBranch: LegalBranch,
  isPublic: boolean
): Promise<number> {
  const recentRows = db
    .prepare(`SELECT case_title FROM matches WHERE case_title IS NOT NULL ORDER BY id DESC LIMIT 50`)
    .all() as Array<{ case_title: string }>;
  const recentTitles = recentRows.map((r) => r.case_title);

  const generated = await generateUniquePeruvianCase(legalBranch, recentTitles, Date.now());
  let finalTitle = generated.titulo.trim();

  const collision = db
    .prepare(`SELECT id FROM matches WHERE case_title = ?`)
    .get(finalTitle) as { id: number } | undefined;
  if (collision) {
    finalTitle = `${finalTitle} (Exp. ${Date.now().toString().slice(-4)})`;
    generated.titulo = finalTitle;
  }

  let code = generateRoomCode();
  while (db.prepare(`SELECT id FROM matches WHERE code = ?`).get(code)) {
    code = generateRoomCode();
  }

  const insertResult = db
    .prepare(
      `INSERT INTO matches (code, mode, legal_branch, case_title, case_json, status, current_phase, current_turn_team, turn_step, is_public, host_user_id)
       VALUES (?, ?, ?, ?, ?, 'WAITING', 0, 'A', 0, ?, ?)`
    )
    .run(code, mode, legalBranch, finalTitle, JSON.stringify(generated), isPublic ? 1 : 0, creatorId);

  const matchId = Number(insertResult.lastInsertRowid);
  db.prepare(
    `INSERT INTO match_participants (match_id, user_id, team, role_label)
     VALUES (?, ?, 'A', 'Litigante Principal (A Favor)')`
  ).run(matchId, creatorId);

  return matchId;
}

// ---------- AUTH ROUTES ----------

apiRouter.post('/auth/register', async (req, res) => {
  try {
    const { username, password } = req.body ?? {};
    const uCheck = validateUsername(String(username ?? ''));
    if (!uCheck.valid) {
      res.status(400).json({ error: uCheck.error });
      return;
    }
    const pCheck = validatePassword(String(password ?? ''));
    if (!pCheck.valid) {
      res.status(400).json({ error: pCheck.error });
      return;
    }

    const existing = db
      .prepare(`SELECT id FROM users WHERE username = ?`)
      .get(uCheck.normalized) as { id: number } | undefined;
    if (existing) {
      res.status(409).json({ error: `El usuario @${uCheck.normalized} ya está registrado.` });
      return;
    }

    const hash = bcrypt.hashSync(String(password), 10);
    const info = db
      .prepare(
        `INSERT INTO users (username, password_hash, role, points, rank_title, is_premium, is_banned, tutorial_completed)
         VALUES (?, ?, 'USER', 0, 'Estudiante de 1er Ciclo', 0, 0, 0)`
      )
      .run(uCheck.normalized, hash);

    const user = db
      .prepare(
        `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
         FROM users WHERE id = ?`
      )
      .get(Number(info.lastInsertRowid)) as {
      id: number;
      username: string;
      role: string;
    };

    const token = await signSessionToken(user);
    setSessionCookie(res, token);
    res.status(201).json({ user });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al registrar.' });
  }
});

apiRouter.post('/auth/login', async (req, res) => {
  try {
    const { username, password } = req.body ?? {};
    const normalized = normalizeUsername(String(username ?? ''));
    if (!normalized || typeof password !== 'string' || !password) {
      res.status(400).json({ error: 'Ingresa tu usuario y contraseña.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, username, password_hash, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
         FROM users WHERE username = ?`
      )
      .get(normalized) as
      | {
          id: number;
          username: string;
          password_hash: string;
          role: string;
          points: number;
          rank_title: string;
          is_premium: number;
          is_banned: number;
          tutorial_completed: number;
          last_seen: string;
          created_at: string;
        }
      | undefined;

    if (!row || !bcrypt.compareSync(password, row.password_hash)) {
      res.status(401).json({ error: 'Credenciales inválidas.' });
      return;
    }

    if (row.is_banned === 1) {
      const settings = getGameSettings();
      res.status(403).json({
        error: 'Tu cuenta ha sido suspendida por administración.',
        code: 'ACCOUNT_BANNED',
        whatsapp_phone: settings.whatsapp_phone,
        username: row.username,
      });
      return;
    }

    db.prepare(`UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?`).run(row.id);

    const { password_hash: _ph, ...safeUser } = row;
    const token = await signSessionToken(safeUser);
    setSessionCookie(res, token);
    res.json({ user: safeUser });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Error al iniciar sesión.' });
  }
});

apiRouter.post('/auth/logout', (_req, res) => {
  clearSessionCookie(res);
  res.json({ ok: true });
});

apiRouter.get('/auth/me', async (req, res) => {
  const settings = getGameSettings();
  const cookieToken = req.cookies?.ius_session as string | undefined;
  if (!cookieToken) {
    res.json({ user: null, whatsapp_phone: settings.whatsapp_phone });
    return;
  }

  const verified = await verifySessionToken(cookieToken);
  if (!verified) {
    clearSessionCookie(res);
    res.json({ user: null, whatsapp_phone: settings.whatsapp_phone });
    return;
  }

  const user = db
    .prepare(
      `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
       FROM users WHERE id = ?`
    )
    .get(verified.userId) as { id: number; is_banned: number } | undefined;

  if (!user || user.is_banned === 1) {
    clearSessionCookie(res);
    res.json({ user: null, whatsapp_phone: settings.whatsapp_phone });
    return;
  }

  db.prepare(`UPDATE users SET last_seen = CURRENT_TIMESTAMP WHERE id = ?`).run(user.id);
  res.json({
    user,
    whatsapp_phone: settings.whatsapp_phone,
  });
});

apiRouter.post('/auth/tutorial-complete', requireAuth, (req: AuthenticatedRequest, res) => {
  db.prepare(`UPDATE users SET tutorial_completed = 1 WHERE id = ?`).run(req.authUser!.id);
  const updated = db
    .prepare(
      `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
       FROM users WHERE id = ?`
    )
    .get(req.authUser!.id);
  res.json({ user: updated });
});

// ---------- SOCIAL & LOBBY ROUTES ----------

apiRouter.get('/social/sync', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const settings = getGameSettings();

  const friendRows = db
    .prepare(
      `SELECT f.id as friendship_id, u.id, u.username, u.points, u.rank_title, u.is_premium, u.last_seen
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END
       WHERE (f.requester_id = ? OR f.addressee_id = ?) AND f.status = 'ACCEPTED' AND u.is_banned = 0
       ORDER BY u.last_seen DESC`
    )
    .all(me.id, me.id, me.id) as Array<{
    friendship_id: number;
    id: number;
    username: string;
    points: number;
    rank_title: string;
    is_premium: number;
    last_seen: string;
  }>;

  const friends = friendRows.map((f) => ({
    ...f,
    online: isUserOnline(f.last_seen),
  }));

  const incomingRequests = db
    .prepare(
      `SELECT f.id as friendship_id, u.id as user_id, u.username, u.points, u.rank_title, f.created_at
       FROM friendships f
       JOIN users u ON u.id = f.requester_id
       WHERE f.addressee_id = ? AND f.status = 'PENDING' AND u.is_banned = 0
       ORDER BY f.id DESC`
    )
    .all(me.id);

  const outgoingRequests = db
    .prepare(
      `SELECT f.id as friendship_id, u.id as user_id, u.username, u.points, u.rank_title, f.created_at
       FROM friendships f
       JOIN users u ON u.id = f.addressee_id
       WHERE f.requester_id = ? AND f.status = 'PENDING' AND u.is_banned = 0
       ORDER BY f.id DESC`
    )
    .all(me.id);

  const incomingInvites = db
    .prepare(
      `SELECT i.id as invite_id, i.match_id, i.team, i.created_at,
              m.code, m.mode, m.legal_branch, m.case_title,
              u.username as sender_username, u.rank_title as sender_rank
       FROM match_invites i
       JOIN matches m ON m.id = i.match_id
       JOIN users u ON u.id = i.sender_id
       WHERE i.receiver_id = ? AND i.status = 'PENDING' AND m.status = 'WAITING'
       ORDER BY i.id DESC`
    )
    .all(me.id);

  const openMatches = db
    .prepare(
      `SELECT m.id, m.code, m.mode, m.legal_branch, m.case_title, m.status, m.created_at,
              h.username as host_username, h.rank_title as host_rank, h.points as host_points,
              (SELECT COUNT(*) FROM match_participants mp WHERE mp.match_id = m.id) as participant_count
       FROM matches m
       LEFT JOIN users h ON h.id = m.host_user_id
       WHERE m.status = 'WAITING' AND m.is_public = 1
       ORDER BY m.id DESC
       LIMIT 20`
    )
    .all();

  const myActiveMatches = db
    .prepare(
      `SELECT m.id, m.code, m.mode, m.legal_branch, m.case_title, m.status, m.current_phase, mp.team
       FROM matches m
       JOIN match_participants mp ON mp.match_id = m.id
       WHERE mp.user_id = ? AND m.status IN ('WAITING', 'ACTIVE', 'DELIBERATING')
       ORDER BY m.id DESC`
    )
    .all(me.id);

  const myRecentMatches = db
    .prepare(
      `SELECT m.id, m.code, m.mode, m.legal_branch, m.case_title, m.winner_team, m.created_at,
              mp.team, mp.points_delta
       FROM matches m
       JOIN match_participants mp ON mp.match_id = m.id
       WHERE mp.user_id = ? AND m.status = 'FINISHED'
       ORDER BY m.id DESC
       LIMIT 10`
    )
    .all(me.id);

  const leaderboard = db
    .prepare(
      `SELECT id, username, points, rank_title, is_premium
       FROM users
       WHERE is_banned = 0 AND role = 'USER'
       ORDER BY points DESC, id ASC
       LIMIT 10`
    )
    .all();

  res.json({
    user: me,
    whatsapp_phone: settings.whatsapp_phone,
    friends,
    incomingRequests,
    outgoingRequests,
    incomingInvites,
    openMatches,
    myActiveMatches,
    myRecentMatches,
    leaderboard,
  });
});

apiRouter.get('/users/search', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const query = normalizeUsername(String(req.query.q ?? ''));
  if (!query) {
    res.json({ users: [] });
    return;
  }

  const rows = db
    .prepare(
      `SELECT id, username, points, rank_title, is_premium, last_seen
       FROM users
       WHERE username LIKE ? AND id != ? AND is_banned = 0
       ORDER BY points DESC
       LIMIT 15`
    )
    .all(`%${query}%`, me.id) as Array<{
    id: number;
    username: string;
    points: number;
    rank_title: string;
    is_premium: number;
    last_seen: string;
  }>;

  const users = rows.map((u) => {
    const rel = db
      .prepare(
        `SELECT id, requester_id, addressee_id, status
         FROM friendships
         WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)
         LIMIT 1`
      )
      .get(me.id, u.id, u.id, me.id) as
      | { id: number; requester_id: number; addressee_id: number; status: string }
      | undefined;

    let relation: 'NONE' | 'ACCEPTED' | 'PENDING_OUT' | 'PENDING_IN' = 'NONE';
    if (rel) {
      if (rel.status === 'ACCEPTED') relation = 'ACCEPTED';
      else if (rel.requester_id === me.id) relation = 'PENDING_OUT';
      else relation = 'PENDING_IN';
    }

    return {
      ...u,
      online: isUserOnline(u.last_seen),
      relation,
      friendshipId: rel?.id ?? null,
    };
  });

  res.json({ users });
});

apiRouter.post('/friends/request', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const targetUserId = Number(req.body?.targetUserId);
  if (!Number.isFinite(targetUserId) || targetUserId <= 0 || targetUserId === me.id) {
    res.status(400).json({ error: 'Usuario destino inválido.' });
    return;
  }

  const target = db
    .prepare(`SELECT id, is_banned FROM users WHERE id = ?`)
    .get(targetUserId) as { id: number; is_banned: number } | undefined;
  if (!target || target.is_banned === 1) {
    res.status(404).json({ error: 'Usuario no disponible.' });
    return;
  }

  const existing = db
    .prepare(
      `SELECT id, status FROM friendships
       WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)`
    )
    .get(me.id, targetUserId, targetUserId, me.id) as { id: number; status: string } | undefined;

  if (existing) {
    res.status(409).json({
      error: existing.status === 'ACCEPTED' ? 'Ya son amigos.' : 'Ya existe una solicitud pendiente.',
    });
    return;
  }

  db.prepare(`INSERT INTO friendships (requester_id, addressee_id, status) VALUES (?, ?, 'PENDING')`).run(
    me.id,
    targetUserId
  );
  res.status(201).json({ ok: true });
});

apiRouter.post('/friends/respond', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const friendshipId = Number(req.body?.friendshipId);
  const action = String(req.body?.action ?? '');
  if (!Number.isFinite(friendshipId) || !['ACCEPT', 'REJECT'].includes(action)) {
    res.status(400).json({ error: 'Solicitud inválida.' });
    return;
  }

  const row = db
    .prepare(`SELECT * FROM friendships WHERE id = ? AND addressee_id = ? AND status = 'PENDING'`)
    .get(friendshipId, me.id);
  if (!row) {
    res.status(404).json({ error: 'Solicitud de amistad no encontrada.' });
    return;
  }

  if (action === 'ACCEPT') {
    db.prepare(`UPDATE friendships SET status = 'ACCEPTED' WHERE id = ?`).run(friendshipId);
  } else {
    db.prepare(`DELETE FROM friendships WHERE id = ?`).run(friendshipId);
  }
  res.json({ ok: true });
});

apiRouter.post('/invites/send', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const targetUserId = Number(req.body?.targetUserId);
    const mode = req.body?.mode === '2v2' ? '2v2' : '1v1';
    const branchInput = String(req.body?.legalBranch ?? 'Constitucional');
    const legalBranch: LegalBranch = (LEGAL_BRANCHES as readonly string[]).includes(branchInput)
      ? (branchInput as LegalBranch)
      : 'Constitucional';

    if (!Number.isFinite(targetUserId) || targetUserId <= 0 || targetUserId === me.id) {
      res.status(400).json({ error: 'Amigo destinatario inválido.' });
      return;
    }

    let matchId = Number(req.body?.matchId || 0);
    let invitedTeam: 'A' | 'B' = mode === '2v2' ? 'A' : 'B';

    if (!matchId) {
      matchId = await createMatchWithUniqueCase(me.id, mode, legalBranch, false);
    } else {
      const m = db.prepare(`SELECT mode, status FROM matches WHERE id = ?`).get(matchId) as
        | { mode: string; status: string }
        | undefined;
      if (!m || m.status !== 'WAITING') {
        res.status(400).json({ error: 'La sala ya no está en espera.' });
        return;
      }
      invitedTeam = req.body?.team === 'A' ? 'A' : 'B';
    }

    db.prepare(
      `INSERT INTO match_invites (match_id, sender_id, receiver_id, team, status)
       VALUES (?, ?, ?, ?, 'PENDING')`
    ).run(matchId, me.id, targetUserId, invitedTeam);

    res.status(201).json({ matchId });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : 'No se pudo generar la invitación con IA.',
    });
  }
});

apiRouter.post('/invites/respond', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const inviteId = Number(req.body?.inviteId);
  const action = String(req.body?.action ?? '');
  if (!Number.isFinite(inviteId) || !['ACCEPT', 'DECLINE'].includes(action)) {
    res.status(400).json({ error: 'Acción inválida.' });
    return;
  }

  const invite = db
    .prepare(`SELECT * FROM match_invites WHERE id = ? AND receiver_id = ? AND status = 'PENDING'`)
    .get(inviteId, me.id) as
    | { id: number; match_id: number; team: 'A' | 'B' }
    | undefined;
  if (!invite) {
    res.status(404).json({ error: 'Invitación no encontrada.' });
    return;
  }

  if (action === 'DECLINE') {
    db.prepare(`UPDATE match_invites SET status = 'DECLINED' WHERE id = ?`).run(inviteId);
    res.json({ ok: true });
    return;
  }

  const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(invite.match_id) as
    | MatchRow
    | undefined;
  if (!match || match.status !== 'WAITING') {
    db.prepare(`UPDATE match_invites SET status = 'EXPIRED' WHERE id = ?`).run(inviteId);
    res.status(400).json({ error: 'La sala ya inició o fue cerrada.' });
    return;
  }

  const already = db
    .prepare(`SELECT id FROM match_participants WHERE match_id = ? AND user_id = ?`)
    .get(match.id, me.id);
  if (!already) {
    const teamCap = match.mode === '2v2' ? 2 : 1;
    const countA = (
      db
        .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'A'`)
        .get(match.id) as { c: number }
    ).c;
    const countB = (
      db
        .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'B'`)
        .get(match.id) as { c: number }
    ).c;

    let chosenTeam: 'A' | 'B' | null = null;
    if (invite.team === 'A' && countA < teamCap) chosenTeam = 'A';
    else if (invite.team === 'B' && countB < teamCap) chosenTeam = 'B';
    else if (countB < teamCap) chosenTeam = 'B';
    else if (countA < teamCap) chosenTeam = 'A';

    if (!chosenTeam) {
      res.status(409).json({ error: 'La sala está llena.' });
      return;
    }

    db.prepare(
      `INSERT INTO match_participants (match_id, user_id, team, role_label)
       VALUES (?, ?, ?, ?)`
    ).run(
      match.id,
      me.id,
      chosenTeam,
      chosenTeam === 'A' ? 'Litigante (A Favor)' : 'Defensa (En Contra)'
    );
  }

  db.prepare(`UPDATE match_invites SET status = 'ACCEPTED' WHERE id = ?`).run(inviteId);
  res.json({ matchId: match.id });
});

// ---------- MATCH & COURTROOM ROUTES ----------

apiRouter.post('/matches', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const mode = req.body?.mode === '2v2' ? '2v2' : '1v1';
    const branchInput = String(req.body?.legalBranch ?? 'Penal');
    if (!(LEGAL_BRANCHES as readonly string[]).includes(branchInput)) {
      res.status(400).json({ error: 'Rama jurídica inválida.' });
      return;
    }
    const isPublic = req.body?.isPublic !== false;

    const matchId = await createMatchWithUniqueCase(
      me.id,
      mode,
      branchInput as LegalBranch,
      isPublic
    );
    res.status(201).json({ matchId });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Error al generar expediente único con Gemini.',
    });
  }
});

apiRouter.post('/matches/join', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const matchIdParam = Number(req.body?.matchId || 0);
  const codeParam = String(req.body?.code ?? '').trim().toUpperCase();

  const match = matchIdParam
    ? (db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchIdParam) as MatchRow | undefined)
    : (db.prepare(`SELECT * FROM matches WHERE code = ?`).get(codeParam) as MatchRow | undefined);

  if (!match) {
    res.status(404).json({ error: 'Sala no encontrada.' });
    return;
  }

  const existing = db
    .prepare(`SELECT id FROM match_participants WHERE match_id = ? AND user_id = ?`)
    .get(match.id, me.id);
  if (existing) {
    res.json({ matchId: match.id });
    return;
  }

  if (match.status !== 'WAITING') {
    res.status(400).json({ error: 'La audiencia ya comenzó o ha finalizado.' });
    return;
  }

  const teamCap = match.mode === '2v2' ? 2 : 1;
  const countA = (
    db
      .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'A'`)
      .get(match.id) as { c: number }
  ).c;
  const countB = (
    db
      .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'B'`)
      .get(match.id) as { c: number }
  ).c;

  let assignedTeam: 'A' | 'B' | null = null;
  if (countB < teamCap && countB <= countA) assignedTeam = 'B';
  else if (countA < teamCap) assignedTeam = 'A';
  else if (countB < teamCap) assignedTeam = 'B';

  if (!assignedTeam) {
    res.status(409).json({ error: 'La sala ya alcanzó el máximo de litigantes.' });
    return;
  }

  db.prepare(
    `INSERT INTO match_participants (match_id, user_id, team, role_label)
     VALUES (?, ?, ?, ?)`
  ).run(
    match.id,
    me.id,
    assignedTeam,
    assignedTeam === 'A' ? 'Litigante (A Favor)' : 'Defensa (En Contra)'
  );

  res.json({ matchId: match.id });
});

apiRouter.post('/matches/:id/switch-team', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const matchId = Number(req.params.id);
  const targetTeam = req.body?.team === 'A' ? 'A' : 'B';

  const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as MatchRow | undefined;
  if (!match || match.status !== 'WAITING') {
    res.status(400).json({ error: 'Solo puedes cambiar de postura en la sala de espera.' });
    return;
  }

  const participant = db
    .prepare(`SELECT * FROM match_participants WHERE match_id = ? AND user_id = ?`)
    .get(matchId, me.id) as { id: number; team: string } | undefined;
  if (!participant) {
    res.status(403).json({ error: 'No perteneces a esta sala.' });
    return;
  }

  if (participant.team === targetTeam) {
    res.json({ ok: true });
    return;
  }

  const teamCap = match.mode === '2v2' ? 2 : 1;
  const targetCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = ?`)
      .get(matchId, targetTeam) as { c: number }
  ).c;
  if (targetCount >= teamCap) {
    res.status(409).json({ error: `El Equipo ${targetTeam} ya está completo.` });
    return;
  }

  db.prepare(`UPDATE match_participants SET team = ?, role_label = ? WHERE id = ?`).run(
    targetTeam,
    targetTeam === 'A' ? 'Litigante (A Favor)' : 'Defensa (En Contra)',
    participant.id
  );
  res.json({ ok: true });
});

apiRouter.post('/matches/:id/start', requireAuth, (req: AuthenticatedRequest, res) => {
  const me = req.authUser!;
  const matchId = Number(req.params.id);
  const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as MatchRow | undefined;
  if (!match) {
    res.status(404).json({ error: 'Sala no encontrada.' });
    return;
  }
  if (match.host_user_id !== me.id) {
    res.status(403).json({ error: 'Solo el anfitrión puede instalar la audiencia.' });
    return;
  }
  if (match.status !== 'WAITING') {
    res.status(400).json({ error: 'La audiencia ya ha iniciado.' });
    return;
  }

  const countA = (
    db
      .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'A'`)
      .get(matchId) as { c: number }
  ).c;
  const countB = (
    db
      .prepare(`SELECT COUNT(*) as c FROM match_participants WHERE match_id = ? AND team = 'B'`)
      .get(matchId) as { c: number }
  ).c;

  if (countA === 0 || countB === 0) {
    res.status(400).json({
      error: 'Se requiere al menos un litigante en A FAVOR (Equipo A) y uno EN CONTRA (Equipo B) para iniciar.',
    });
    return;
  }

  // Phase 1 (Narrador explicando reglas, caso y posturas) no tiene reloj límite;
  // el temporizador de apertura inicia recién cuando el narrador termina o el anfitrión avanza a Fase 2.
  db.prepare(
    `UPDATE matches
     SET status = 'ACTIVE',
         current_phase = 1,
         current_turn_team = 'ALL',
         turn_step = 0,
         phase_ends_at = NULL
     WHERE id = ?`
  ).run(matchId);

  res.json({ ok: true });
});

apiRouter.post('/match/:id/advance-intro', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const matchId = Number(req.params.id);
    await withMatchLock(matchId, async () => {
      const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
        | MatchRow
        | undefined;
      if (!match || match.status !== 'ACTIVE' || match.current_phase !== 1) {
        return;
      }
      if (match.host_user_id !== me.id) {
        throw new Error('Solo el anfitrión puede adelantar la lectura del expediente.');
      }
      await advanceMatchStep(matchId, false);
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(403).json({ error: err instanceof Error ? err.message : 'Error al avanzar fase.' });
  }
});

apiRouter.get('/match/:id/sync', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const matchId = Number(req.params.id);
    if (!Number.isFinite(matchId) || matchId <= 0) {
      res.status(400).json({ error: 'ID de sala inválido.' });
      return;
    }

    const isParticipant = db
      .prepare(`SELECT id FROM match_participants WHERE match_id = ? AND user_id = ?`)
      .get(matchId, me.id);
    if (!isParticipant && me.role !== 'ADMIN') {
      res.status(403).json({ error: 'No estás inscrito como parte en esta audiencia.' });
      return;
    }

    await withMatchLock(matchId, async () => {
      const m = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as MatchRow | undefined;
      if (!m) return;
      if (m.status === 'ACTIVE' && m.phase_ends_at && Date.now() >= m.phase_ends_at) {
        await advanceMatchStep(matchId, true);
      } else if (m.status === 'DELIBERATING') {
        await finalizeVerdictForMatch(matchId);
      }
    });

    const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
      | MatchRow
      | undefined;
    if (!match) {
      res.status(404).json({ error: 'Sala no encontrada.' });
      return;
    }

    const participants = db
      .prepare(
        `SELECT mp.id, mp.user_id, mp.team, mp.role_label, mp.skills_used, mp.points_delta,
                u.username, u.points, u.rank_title, u.is_premium, u.last_seen
         FROM match_participants mp
         JOIN users u ON u.id = mp.user_id
         WHERE mp.match_id = ?
         ORDER BY mp.team ASC, mp.id ASC`
      )
      .all(matchId) as Array<{
      id: number;
      user_id: number;
      team: 'A' | 'B';
      role_label: string;
      skills_used: number;
      points_delta: number;
      username: string;
      points: number;
      rank_title: string;
      is_premium: number;
      last_seen: string;
    }>;

    const messages = db
      .prepare(
        `SELECT id, match_id, user_id, sender_name, team, phase, content, was_cut_off, created_at
         FROM match_messages
         WHERE match_id = ?
         ORDER BY id ASC`
      )
      .all(matchId);

    const settings = getGameSettings();

    res.json({
      match: {
        id: match.id,
        code: match.code,
        mode: match.mode,
        legal_branch: match.legal_branch,
        case_title: match.case_title,
        status: match.status,
        current_phase: match.current_phase,
        current_turn_team: match.current_turn_team,
        turn_step: match.turn_step,
        phase_ends_at: match.phase_ends_at,
        winner_team: match.winner_team,
        judge_question: match.judge_question,
        is_public: match.is_public,
        host_user_id: match.host_user_id,
        created_at: match.created_at,
      },
      caseData: match.case_json ? JSON.parse(match.case_json) : null,
      verdictData: match.ai_verdict_json ? JSON.parse(match.ai_verdict_json) : null,
      participants: participants.map((p) => ({
        ...p,
        online: isUserOnline(p.last_seen),
      })),
      messages,
      settings,
      serverNow: Date.now(),
    });
  } catch (err) {
    res.status(502).json({
      error:
        err instanceof Error
          ? err.message
          : 'Error al sincronizar la audiencia.',
    });
  }
});

apiRouter.post('/match/:id/message', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const matchId = Number(req.params.id);
    const rawContent = String(req.body?.content ?? '').trim();
    const wasCutOff = Boolean(req.body?.wasCutOff);

    const result = await withMatchLock(matchId, async () => {
      const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
        | MatchRow
        | undefined;
      if (!match || match.status !== 'ACTIVE') {
        throw new Error('La audiencia no está activa.');
      }
      if (match.current_phase < 2 || match.current_phase > 5) {
        throw new Error('Aún no es fase de alegatos.');
      }

      const participant = db
        .prepare(`SELECT * FROM match_participants WHERE match_id = ? AND user_id = ?`)
        .get(matchId, me.id) as { id: number; team: 'A' | 'B' } | undefined;
      if (!participant) {
        throw new Error('No perteneces a esta audiencia.');
      }
      if (participant.team !== match.current_turn_team) {
        throw new Error('No es el turno de tu equipo.');
      }

      const finalText = wasCutOff
        ? `${rawContent || '(Sin contenido dictado)'} [Corte por tiempo agotado]`
        : rawContent;

      if (!finalText) {
        throw new Error('Escribe o dicta tu argumento antes de enviarlo.');
      }

      db.prepare(
        `INSERT INTO match_messages (match_id, user_id, sender_name, team, phase, content, was_cut_off)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(
        matchId,
        me.id,
        `@${me.username}`,
        participant.team,
        match.current_phase,
        finalText,
        wasCutOff ? 1 : 0
      );

      await advanceMatchStep(matchId, false);
      return { ok: true };
    });

    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'No se pudo registrar el argumento.',
    });
  }
});

apiRouter.post('/match/:id/skill', requireAuth, async (req: AuthenticatedRequest, res) => {
  try {
    const me = req.authUser!;
    const matchId = Number(req.params.id);
    const skillId = String(req.body?.skillId ?? '');

    if (!['extension', 'objection', 'codes', 'jurisprudence', 'fallacy'].includes(skillId)) {
      res.status(400).json({ error: 'Habilidad táctica desconocida.' });
      return;
    }

    const isPremiumSkill = ['codes', 'jurisprudence', 'fallacy'].includes(skillId);
    if (isPremiumSkill && me.is_premium !== 1 && me.role !== 'ADMIN') {
      res.status(403).json({
        error: 'Habilidad exclusiva para miembros Premium.',
        code: 'PREMIUM_REQUIRED',
      });
      return;
    }

    const payload = await withMatchLock(matchId, async () => {
      const match = db.prepare(`SELECT * FROM matches WHERE id = ?`).get(matchId) as
        | MatchRow
        | undefined;
      if (!match || match.status !== 'ACTIVE') {
        throw new Error('Solo puedes usar habilidades durante una audiencia activa.');
      }

      const participant = db
        .prepare(`SELECT * FROM match_participants WHERE match_id = ? AND user_id = ?`)
        .get(matchId, me.id) as
        | { id: number; team: 'A' | 'B'; skills_used: number }
        | undefined;
      if (!participant) {
        throw new Error('No perteneces a esta audiencia.');
      }
      if (participant.skills_used >= 2) {
        throw new Error('Ya utilizaste el máximo de 2 habilidades tácticas en esta partida.');
      }

      if (skillId === 'extension') {
        const nextEndsAt = Math.max(Date.now(), match.phase_ends_at || Date.now()) + 20_000;
        db.prepare(`UPDATE matches SET phase_ends_at = ? WHERE id = ?`).run(nextEndsAt, matchId);
        db.prepare(`UPDATE match_participants SET skills_used = skills_used + 1 WHERE id = ?`).run(
          participant.id
        );
        db.prepare(
          `INSERT INTO match_messages (match_id, user_id, sender_name, team, phase, content, was_cut_off)
           VALUES (?, NULL, 'Tribunal Digital', 'JUDGE', ?, ?, 0)`
        ).run(
          matchId,
          match.current_phase,
          `PRÓRROGA CONCEDIDA (+20s): @${me.username} (Equipo ${participant.team}) activó tiempo adicional.`
        );
        return {
          public: true,
          result: {
            titulo_tactico: 'Prórroga Concedida (+20s)',
            analisis: 'Se han añadido 20 segundos adicionales al reloj del turno actual.',
            recomendacion: 'Aprovecha el tiempo extra para redondear tu petitorio y cita normativa.',
          },
        };
      }

      const caseData = JSON.parse(match.case_json) as PeruvianCaseData;
      const msgs = db
        .prepare(
          `SELECT sender_name, team, phase, content FROM match_messages WHERE match_id = ? AND team IN ('A', 'B') ORDER BY id ASC`
        )
        .all(matchId) as Array<{
        sender_name: string;
        team: string;
        phase: number;
        content: string;
      }>;

      const aiResult = await evaluateTacticalSkill(
        skillId as 'objection' | 'codes' | 'jurisprudence' | 'fallacy',
        caseData,
        msgs,
        participant.team
      );

      db.prepare(`UPDATE match_participants SET skills_used = skills_used + 1 WHERE id = ?`).run(
        participant.id
      );

      if (skillId === 'objection') {
        db.prepare(
          `INSERT INTO match_messages (match_id, user_id, sender_name, team, phase, content, was_cut_off)
           VALUES (?, NULL, 'Juez Supremo IA · Objeción', 'JUDGE', ?, ?, 0)`
        ).run(
          matchId,
          match.current_phase,
          `OBJECIÓN RELÁMPAGO de @${me.username} (Equipo ${participant.team}) — ${
            aiResult.objecion_procede ? 'FUNDADA' : 'INFUNDADA'
          }: ${aiResult.analisis}`
        );
      }

      return {
        public: skillId === 'objection',
        result: aiResult,
      };
    });

    res.json(payload);
  } catch (err) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Error al ejecutar habilidad táctica.',
    });
  }
});

// ---------- ADMIN ROUTES ----------

apiRouter.get('/admin/overview', requireAuth, requireAdmin, (_req, res) => {
  const settings = getGameSettings();
  const users = db
    .prepare(
      `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
       FROM users
       ORDER BY id DESC`
    )
    .all() as Array<{
    id: number;
    username: string;
    role: string;
    points: number;
    rank_title: string;
    is_premium: number;
    is_banned: number;
    tutorial_completed: number;
    last_seen: string;
    created_at: string;
  }>;

  const matches = db
    .prepare(
      `SELECT id, code, mode, legal_branch, case_title, status, winner_team, created_at
       FROM matches
       ORDER BY id DESC
       LIMIT 30`
    )
    .all();

  res.json({
    settings,
    users: users.map((u) => ({ ...u, online: isUserOnline(u.last_seen) })),
    matches,
  });
});

apiRouter.put('/admin/settings', requireAuth, requireAdmin, (req, res) => {
  const body = req.body ?? {};
  const intro_sec = Math.max(10, Math.min(300, Number(body.intro_sec ?? 40)));
  const opening_sec = Math.max(15, Math.min(300, Number(body.opening_sec ?? 75)));
  const debate_sec = Math.max(15, Math.min(300, Number(body.debate_sec ?? 90)));
  const judge_q_sec = Math.max(15, Math.min(300, Number(body.judge_q_sec ?? 45)));
  const closing_sec = Math.max(15, Math.min(300, Number(body.closing_sec ?? 60)));
  const points_win = Math.max(1, Math.min(500, Number(body.points_win ?? 25)));
  const points_loss = Math.max(-200, Math.min(0, Number(body.points_loss ?? -15)));
  const whatsapp_phone = String(body.whatsapp_phone ?? '51986460981').replace(/[^0-9]/g, '') || '51986460981';
  const judge_strictness = ['MODERADO', 'ALTO', 'IMPLACABLE'].includes(body.judge_strictness)
    ? body.judge_strictness
    : 'ALTO';
  const music_enabled = Number(body.music_enabled) === 0 ? 0 : 1;
  const clampVol = (v: unknown, fallback: number) =>
    Math.max(0, Math.min(100, Math.round(Number.isFinite(Number(v)) ? Number(v) : fallback)));
  const music_vol_narration = clampVol(body.music_vol_narration, 45);
  const music_vol_debate = clampVol(body.music_vol_debate, 15);
  const music_vol_verdict = clampVol(body.music_vol_verdict, 50);

  db.prepare(
    `UPDATE game_settings
     SET intro_sec = ?,
         opening_sec = ?,
         debate_sec = ?,
         judge_q_sec = ?,
         closing_sec = ?,
         points_win = ?,
         points_loss = ?,
         whatsapp_phone = ?,
         judge_strictness = ?,
         music_enabled = ?,
         music_vol_narration = ?,
         music_vol_debate = ?,
         music_vol_verdict = ?
     WHERE id = 1`
  ).run(
    intro_sec,
    opening_sec,
    debate_sec,
    judge_q_sec,
    closing_sec,
    points_win,
    points_loss,
    whatsapp_phone,
    judge_strictness,
    music_enabled,
    music_vol_narration,
    music_vol_debate,
    music_vol_verdict
  );

  res.json({ settings: getGameSettings() });
});

apiRouter.post(
  '/admin/music/upload',
  requireAuth,
  requireAdmin,
  express.raw({ type: () => true, limit: '15mb' }),
  (req, res) => {
    const stageRaw = String(req.query.stage ?? '');
    if (!['narration', 'debate', 'verdict'].includes(stageRaw)) {
      res.status(400).json({ error: 'Momento de audio inválido.' });
      return;
    }
    const stage = stageRaw as AudioStageKey;

    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      res.status(400).json({ error: 'No se recibió ningún archivo de audio.' });
      return;
    }
    if (req.body.length > 15 * 1024 * 1024) {
      res.status(413).json({ error: 'El archivo de audio supera el máximo de 15 MB.' });
      return;
    }

    const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
    const detected = detectValidAudioFormat(req.body, contentType);
    if (!detected) {
      res.status(400).json({
        error: 'Formato de audio no válido. Sube un archivo MP3, WAV, OGG, M4A o WEBM.',
      });
      return;
    }

    let rawHeaderName = String(req.headers['x-original-filename'] ?? '');
    try {
      rawHeaderName = decodeURIComponent(rawHeaderName);
    } catch {
      // Keep raw string if malformed URI component
    }
    const safeDisplayName =
      path
        .basename(rawHeaderName)
        .replace(/[^\w.\- ()áéíóúÁÉÍÓÚñÑ]/g, '')
        .slice(0, 80) || `musica_${stage}.${detected.ext}`;

    const filename = `track_${stage}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}.${detected.ext}`;
    const resolved = path.resolve(AUDIO_DIR, filename);
    if (!resolved.startsWith(AUDIO_DIR + path.sep)) {
      res.status(400).json({ error: 'Ruta de archivo inválida.' });
      return;
    }

    const currentSettings = getGameSettings();
    const prevUrl =
      stage === 'narration'
        ? currentSettings.music_narration_url
        : stage === 'debate'
        ? currentSettings.music_debate_url
        : currentSettings.music_verdict_url;

    fs.writeFileSync(resolved, req.body);
    deleteAudioFileByUrl(prevUrl);

    const urlValue = `/api/audio/${filename}`;
    if (stage === 'narration') {
      db.prepare(
        `UPDATE game_settings SET music_narration_url = ?, music_narration_name = ? WHERE id = 1`
      ).run(urlValue, safeDisplayName);
    } else if (stage === 'debate') {
      db.prepare(
        `UPDATE game_settings SET music_debate_url = ?, music_debate_name = ? WHERE id = 1`
      ).run(urlValue, safeDisplayName);
    } else {
      db.prepare(
        `UPDATE game_settings SET music_verdict_url = ?, music_verdict_name = ? WHERE id = 1`
      ).run(urlValue, safeDisplayName);
    }

    res.json({ settings: getGameSettings() });
  }
);

apiRouter.delete('/admin/music/:stage', requireAuth, requireAdmin, (req, res) => {
  const stageRaw = String(req.params.stage ?? '');
  if (!['narration', 'debate', 'verdict'].includes(stageRaw)) {
    res.status(400).json({ error: 'Momento de audio inválido.' });
    return;
  }
  const stage = stageRaw as AudioStageKey;
  const currentSettings = getGameSettings();
  const prevUrl =
    stage === 'narration'
      ? currentSettings.music_narration_url
      : stage === 'debate'
      ? currentSettings.music_debate_url
      : currentSettings.music_verdict_url;

  deleteAudioFileByUrl(prevUrl);

  if (stage === 'narration') {
    db.prepare(`UPDATE game_settings SET music_narration_url = '', music_narration_name = '' WHERE id = 1`).run();
  } else if (stage === 'debate') {
    db.prepare(`UPDATE game_settings SET music_debate_url = '', music_debate_name = '' WHERE id = 1`).run();
  } else {
    db.prepare(`UPDATE game_settings SET music_verdict_url = '', music_verdict_name = '' WHERE id = 1`).run();
  }

  res.json({ settings: getGameSettings() });
});

apiRouter.get('/audio/:filename', requireAuth, (req, res) => {
  const fname = String(req.params.filename ?? '');
  const match = fname.match(/^track_(narration|debate|verdict)_\d+_[a-f0-9]+\.(mp3|wav|ogg|m4a|webm)$/);
  if (!match) {
    res.status(404).json({ error: 'Audio no encontrado.' });
    return;
  }

  const resolved = path.resolve(AUDIO_DIR, fname);
  if (!resolved.startsWith(AUDIO_DIR + path.sep) || !fs.existsSync(resolved)) {
    res.status(404).json({ error: 'Audio no encontrado.' });
    return;
  }

  const ext = match[2];
  res.setHeader('Content-Type', AUDIO_MIME_MAP[ext] || 'audio/mpeg');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'private, max-age=3600');
  res.sendFile(resolved);
});

apiRouter.patch('/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    res.status(400).json({ error: 'ID de usuario inválido.' });
    return;
  }

  const target = db.prepare(`SELECT * FROM users WHERE id = ?`).get(targetId) as
    | { id: number; role: string; is_premium: number; is_banned: number; points: number }
    | undefined;
  if (!target) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }

  const is_premium =
    typeof req.body?.is_premium === 'boolean'
      ? req.body.is_premium
        ? 1
        : 0
      : target.is_premium;

  let is_banned = target.is_banned;
  if (typeof req.body?.is_banned === 'boolean') {
    if (target.id === req.authUser!.id) {
      res.status(400).json({ error: 'No puedes suspender tu propia cuenta de administrador.' });
      return;
    }
    is_banned = req.body.is_banned ? 1 : 0;
  }

  let points = target.points;
  let rankUpdate = '';
  const params: Array<string | number> = [is_premium, is_banned];
  if (typeof req.body?.points === 'number' && Number.isFinite(req.body.points)) {
    const next = applyPointsDelta(0, Math.max(0, Math.floor(req.body.points)));
    points = next.points;
    rankUpdate = ', points = ?, rank_title = ?';
    params.push(points, next.rankTitle);
  }
  params.push(targetId);

  db.prepare(
    `UPDATE users SET is_premium = ?, is_banned = ?${rankUpdate} WHERE id = ?`
  ).run(...params);

  const updated = db
    .prepare(
      `SELECT id, username, role, points, rank_title, is_premium, is_banned, tutorial_completed, last_seen, created_at
       FROM users WHERE id = ?`
    )
    .get(targetId);
  res.json({ user: updated });
});

apiRouter.delete('/admin/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
  const targetId = Number(req.params.id);
  if (!Number.isFinite(targetId) || targetId <= 0) {
    res.status(400).json({ error: 'ID de usuario inválido.' });
    return;
  }

  if (targetId === req.authUser!.id) {
    res.status(400).json({ error: 'No puedes eliminar tu propia cuenta de administrador.' });
    return;
  }

  const target = db
    .prepare(`SELECT id, role, username FROM users WHERE id = ?`)
    .get(targetId) as { id: number; role: string; username: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'Usuario no encontrado.' });
    return;
  }
  if (target.role === 'ADMIN') {
    res.status(403).json({ error: 'No se permite eliminar cuentas con rol de administrador.' });
    return;
  }

  const tx = db.transaction(() => {
    db.prepare(`UPDATE match_messages SET user_id = NULL WHERE user_id = ?`).run(targetId);
    db.prepare(`DELETE FROM users WHERE id = ?`).run(targetId);
  });
  tx();

  res.json({ ok: true, deletedUsername: target.username });
});

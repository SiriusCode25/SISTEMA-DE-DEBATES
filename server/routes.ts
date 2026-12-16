import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { Router } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { LEGAL_BRANCHES, type AdminPlatformAnalytics } from '../src/shared/rules';
import {
  evaluateTacticalSkill,
  generateAdminAnalyticsInsight,
  generateFinalVerdict,
  generateJudgeFlashQuestion,
  generateSpecialEventCase,
  generateStrategicTournamentBracket,
  generateUniquePeruvianCase,
  type PeruvianCaseData,
} from './gemini';

function getFirebaseProjectId(): string {
  const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  if (fs.existsSync(cfgPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed.projectId;
      }
    } catch {
      // Fallback to env if unreadable
    }
  }
  return process.env.GOOGLE_CLOUD_PROJECT || '';
}

const projectId = getFirebaseProjectId();
const adminApp = getApps().length
  ? getApp()
  : initializeApp(projectId ? { projectId } : {});
const adminAuth = getAuth(adminApp);

interface AuthenticatedRequest extends Request {
  firebaseUid?: string;
  firebaseEmail?: string;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization || '';
  if (!authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Debes iniciar sesión para usar el Juez IA.' });
    return;
  }
  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'Token de sesión ausente.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(idToken);
    if (!decoded.uid) {
      res.status(401).json({ error: 'Sesión inválida.' });
      return;
    }
    req.firebaseUid = decoded.uid;
    req.firebaseEmail = decoded.email || '';
    next();
  } catch {
    res.status(401).json({ error: 'Tu sesión expiró. Vuelve a iniciar sesión.' });
  }
}

export const apiRouter = Router();

apiRouter.get('/health', (_req, res) => {
  res.json({ ok: true, persistence: 'firestore' });
});

apiRouter.post('/gemini/case', requireFirebaseAuth, async (req, res) => {
  try {
    const { legalBranch, recentTitles, seed } = req.body ?? {};
    const branch = String(legalBranch ?? '');
    if (!LEGAL_BRANCHES.includes(branch as (typeof LEGAL_BRANCHES)[number])) {
      res.status(400).json({ error: 'Rama jurídica inválida.' });
      return;
    }
    const safeTitles = Array.isArray(recentTitles)
      ? recentTitles
          .slice(0, 50)
          .map((t) => String(t ?? '').trim().slice(0, 200))
          .filter(Boolean)
      : [];
    const safeSeed = Number.isFinite(Number(seed)) ? Number(seed) : Date.now();
    const caseData = await generateUniquePeruvianCase(branch, safeTitles, safeSeed);
    res.json({ caseData });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error al generar el expediente jurídico.',
    });
  }
});

apiRouter.post('/gemini/judge-question', requireFirebaseAuth, async (req, res) => {
  try {
    const { caseData, messages, strictness } = req.body ?? {};
    if (!caseData || typeof caseData !== 'object') {
      res.status(400).json({ error: 'Expediente inválido.' });
      return;
    }
    const safeMessages = Array.isArray(messages)
      ? messages.slice(0, 80).map((m: Record<string, unknown>) => ({
          sender_name: String(m.sender_name ?? '').slice(0, 40),
          team: String(m.team ?? 'A').slice(0, 10),
          phase: Number(m.phase ?? 1),
          content: String(m.content ?? '').slice(0, 3500),
        }))
      : [];
    const safeStrictness = ['MODERADO', 'ALTO', 'IMPLACABLE'].includes(String(strictness))
      ? String(strictness)
      : 'ALTO';

    const question = await generateJudgeFlashQuestion(
      caseData as PeruvianCaseData,
      safeMessages,
      safeStrictness
    );
    res.json({ question });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error al generar la pregunta del Juez IA.',
    });
  }
});

apiRouter.post('/gemini/skill', requireFirebaseAuth, async (req, res) => {
  try {
    const { skillId, caseData, messages, userTeam } = req.body ?? {};
    if (!['objection', 'codes', 'jurisprudence', 'fallacy'].includes(String(skillId))) {
      res.status(400).json({ error: 'Habilidad táctica desconocida.' });
      return;
    }
    if (!caseData || typeof caseData !== 'object') {
      res.status(400).json({ error: 'Expediente inválido.' });
      return;
    }
    const safeTeam = userTeam === 'B' ? 'B' : 'A';
    const safeMessages = Array.isArray(messages)
      ? messages.slice(0, 80).map((m: Record<string, unknown>) => ({
          sender_name: String(m.sender_name ?? '').slice(0, 40),
          team: String(m.team ?? 'A').slice(0, 10),
          phase: Number(m.phase ?? 1),
          content: String(m.content ?? '').slice(0, 3500),
        }))
      : [];

    const result = await evaluateTacticalSkill(
      skillId as 'objection' | 'codes' | 'jurisprudence' | 'fallacy',
      caseData as PeruvianCaseData,
      safeMessages,
      safeTeam
    );
    res.json({ result });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'No se pudo procesar la habilidad táctica.',
    });
  }
});

apiRouter.post('/gemini/verdict', requireFirebaseAuth, async (req, res) => {
  try {
    const { caseData, messages, strictness } = req.body ?? {};
    if (!caseData || typeof caseData !== 'object') {
      res.status(400).json({ error: 'Expediente inválido.' });
      return;
    }
    const safeMessages = Array.isArray(messages)
      ? messages.slice(0, 100).map((m: Record<string, unknown>) => ({
          sender_name: String(m.sender_name ?? '').slice(0, 40),
          team: String(m.team ?? 'A').slice(0, 10),
          phase: Number(m.phase ?? 1),
          content: String(m.content ?? '').slice(0, 3500),
          was_cut_off: Number(m.was_cut_off ?? 0),
        }))
      : [];
    const safeStrictness = ['MODERADO', 'ALTO', 'IMPLACABLE'].includes(String(strictness))
      ? String(strictness)
      : 'ALTO';

    const verdict = await generateFinalVerdict(
      caseData as PeruvianCaseData,
      safeMessages,
      safeStrictness
    );
    res.json({ verdict });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error al emitir el veredicto del Juez IA.',
    });
  }
});

apiRouter.post('/gemini/special-case', requireFirebaseAuth, async (req, res) => {
  try {
    const { legalBranch, eventTitle, complexity, recentTitles, seed } = req.body ?? {};
    const branch = String(legalBranch ?? 'Constitucional');
    if (!LEGAL_BRANCHES.includes(branch as (typeof LEGAL_BRANCHES)[number])) {
      res.status(400).json({ error: 'Rama jurídica inválida para el evento especial.' });
      return;
    }
    const safeTitle = String(eventTitle ?? 'Torneo Especial de Litigación').trim().slice(0, 180);
    const safeComplexity = ['ALTO IMPACTO', 'CRISIS CONSTITUCIONAL', 'SUPREMO'].includes(String(complexity))
      ? String(complexity)
      : 'SUPREMO';
    const safeRecent = Array.isArray(recentTitles)
      ? recentTitles.slice(0, 30).map((t) => String(t ?? '').trim().slice(0, 200)).filter(Boolean)
      : [];
    const safeSeed = Number.isFinite(Number(seed)) ? Number(seed) : Date.now();

    const caseData = await generateSpecialEventCase({
      legalBranch: branch,
      eventTitle: safeTitle,
      complexity: safeComplexity,
      recentTitles: safeRecent,
      seed: safeSeed,
    });
    res.json({ caseData });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error al generar el caso fuerte del evento especial.',
    });
  }
});

apiRouter.post('/gemini/tournament-bracket', requireFirebaseAuth, async (req, res) => {
  try {
    const { eventTitle, legalBranch, round, players } = req.body ?? {};
    if (!Array.isArray(players) || players.length < 2) {
      res.status(400).json({ error: 'Se requieren al menos 2 participantes aprobados para generar los cruces.' });
      return;
    }
    const safePlayers = players.slice(0, 64).map((p: Record<string, unknown>) => ({
      uid: String(p.uid ?? '').trim().slice(0, 128),
      username: String(p.username ?? '').trim().slice(0, 24),
      rank_title: String(p.rank_title ?? 'Estudiante de 1er Ciclo').trim().slice(0, 64),
      points: Number.isFinite(Number(p.points)) ? Number(p.points) : 0,
    })).filter((p) => p.uid && p.username);

    const bracket = await generateStrategicTournamentBracket({
      eventTitle: String(eventTitle ?? 'Evento Especial').trim().slice(0, 180),
      legalBranch: String(legalBranch ?? 'Constitucional').trim().slice(0, 40),
      round: Math.max(1, Math.min(20, Number(round) || 1)),
      players: safePlayers,
    });
    res.json({ bracket });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'Error al generar los emparejamientos estratégicos.',
    });
  }
});

apiRouter.post('/gemini/admin-analytics', requireFirebaseAuth, async (req, res) => {
  try {
    const { analytics } = req.body ?? {};
    if (!analytics || typeof analytics !== 'object') {
      res.status(400).json({ error: 'Métricas estadísticas inválidas.' });
      return;
    }
    const insight = await generateAdminAnalyticsInsight(analytics as AdminPlatformAnalytics);
    res.json({ insight });
  } catch (err) {
    res.status(500).json({
      error: err instanceof Error ? err.message : 'No se pudo generar la interpretación estadística con IA.',
    });
  }
});


import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPointsDelta,
  buildAdminPlatformAnalytics,
  buildFallbackAnalyticsInsight,
  buildTurnNarrationPrompt,
  buildWhatsAppEventUrl,
  buildWhatsAppPremiumUrl,
  buildWhatsAppUnbanUrl,
  calculateRankTitle,
  canTicketsPair,
  DEFAULT_GAME_SETTINGS,
  detectValidAudioFormatClient,
  getDesignatedSpeakerForTurn,
  getNextCourtroomStep,
  getNextRankInfo,
  getTournamentRoundLabel,
  isUserOnline,
  MAX_SKILLS_PER_DEBATE,
  resolveDebateSubmissionState,
  resolveMatchedBranch,
  resolveStageAudioConfig,
  selectRandomMatchGroup,
  unlockTurnTimerAfterNarration,
  validateAnnouncementPayload,
  validateEmail,
  validateFeedbackPayload,
  validateFullName,
  validatePassword,
  validatePhoneNumber,
  validateUsername,
  validateWhatsAppGroupUrl,
} from './rules';

test('calculateRankTitle maps points across all 5 Peruvian legal ranks', () => {
  assert.equal(calculateRankTitle(-20), 'Estudiante de 1er Ciclo');
  assert.equal(calculateRankTitle(0), 'Estudiante de 1er Ciclo');
  assert.equal(calculateRankTitle(199), 'Estudiante de 1er Ciclo');
  assert.equal(calculateRankTitle(200), 'Practicante Preprofesional');
  assert.equal(calculateRankTitle(499), 'Practicante Preprofesional');
  assert.equal(calculateRankTitle(500), 'Secigrista');
  assert.equal(calculateRankTitle(999), 'Secigrista');
  assert.equal(calculateRankTitle(1000), 'Abogado Litigante');
  assert.equal(calculateRankTitle(1999), 'Abogado Litigante');
  assert.equal(calculateRankTitle(2000), 'Magistrado Supremo');
  assert.equal(calculateRankTitle(4500), 'Magistrado Supremo');
});

test('getNextRankInfo computes remaining points and progress accurately', () => {
  const info = getNextRankInfo(100);
  assert.equal(info.currentTitle, 'Estudiante de 1er Ciclo');
  assert.equal(info.nextTitle, 'Practicante Preprofesional');
  assert.equal(info.pointsNeeded, 100);
  assert.equal(info.progressPercent, 50);

  const maxInfo = getNextRankInfo(2400);
  assert.equal(maxInfo.nextTitle, null);
  assert.equal(maxInfo.progressPercent, 100);
});

test('applyPointsDelta floors at 0 and recalculates rank', () => {
  const loss = applyPointsDelta(10, -15);
  assert.equal(loss.points, 0);
  assert.equal(loss.rankTitle, 'Estudiante de 1er Ciclo');

  const promotion = applyPointsDelta(180, 25);
  assert.equal(promotion.points, 205);
  assert.equal(promotion.rankTitle, 'Practicante Preprofesional');
});

test('validateUsername, validateFullName, validateEmail and validatePassword enforce clean rules', () => {
  const u1 = validateUsername('@Carlos_Lex');
  assert.equal(u1.valid, true);
  assert.equal(u1.normalized, 'carlos_lex');

  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('bad user!').valid, false);

  const fn1 = validateFullName('  Carlos   Mendoza  ');
  assert.equal(fn1.valid, true);
  assert.equal(fn1.normalized, 'Carlos Mendoza');
  assert.equal(validateFullName('ab').valid, false);

  const em1 = validateEmail('  Abogado@Peru.COM  ');
  assert.equal(em1.valid, true);
  assert.equal(em1.normalized, 'abogado@peru.com');
  assert.equal(validateEmail('correo-invalido').valid, false);

  assert.equal(validatePassword('12345').valid, false);
  assert.equal(validatePassword('Secret2026').valid, true);
});

test('buildWhatsAppPremiumUrl and buildWhatsAppUnbanUrl format phone and username cleanly', () => {
  const url = buildWhatsAppPremiumUrl('+51 986 460 981', '@abogado_lima');
  assert.ok(url.startsWith('https://wa.me/51986460981?text='));
  assert.ok(decodeURIComponent(url).includes('@abogado_lima'));

  const unbanUrl = buildWhatsAppUnbanUrl('51986460981', '@suspendido_pe');
  assert.ok(unbanUrl.startsWith('https://wa.me/51986460981?text='));
  assert.ok(decodeURIComponent(unbanUrl).includes('@suspendido_pe'));
  assert.ok(decodeURIComponent(unbanUrl).includes('suspendida'));
});

test('isUserOnline detects 30s presence window from UTC timestamp', () => {
  const now = Date.UTC(2026, 11, 14, 18, 0, 30);
  assert.equal(isUserOnline('2026-12-14 18:00:10', now), true);
  assert.equal(isUserOnline('2026-12-14 17:59:50', now), false);
  assert.equal(isUserOnline(null, now), false);
});

test('getNextCourtroomStep transitions cleanly across all 5 phases and 2 debate rounds', () => {
  const settings = DEFAULT_GAME_SETTINGS;

  let step = getNextCourtroomStep({ current_phase: 1, current_turn_team: 'ALL', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 2);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.durationSec, 75);

  step = getNextCourtroomStep({ current_phase: 2, current_turn_team: 'A', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 2);
  assert.equal(step.nextTurnTeam, 'B');

  step = getNextCourtroomStep({ current_phase: 2, current_turn_team: 'B', turn_step: 1 }, settings);
  assert.equal(step.nextPhase, 3);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.nextTurnStep, 0);
  assert.equal(step.durationSec, 90);

  step = getNextCourtroomStep({ current_phase: 3, current_turn_team: 'A', turn_step: 0 }, settings);
  assert.equal(step.nextTurnTeam, 'B');
  assert.equal(step.nextTurnStep, 1);

  step = getNextCourtroomStep({ current_phase: 3, current_turn_team: 'B', turn_step: 1 }, settings);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.nextTurnStep, 2);

  step = getNextCourtroomStep({ current_phase: 3, current_turn_team: 'A', turn_step: 2 }, settings);
  assert.equal(step.nextTurnTeam, 'B');
  assert.equal(step.nextTurnStep, 3);

  step = getNextCourtroomStep({ current_phase: 3, current_turn_team: 'B', turn_step: 3 }, settings);
  assert.equal(step.nextPhase, 4);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.requiresJudgeQuestion, true);
  assert.equal(step.durationSec, 45);

  step = getNextCourtroomStep({ current_phase: 4, current_turn_team: 'A', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 4);
  assert.equal(step.nextTurnTeam, 'B');

  step = getNextCourtroomStep({ current_phase: 4, current_turn_team: 'B', turn_step: 1 }, settings);
  assert.equal(step.nextPhase, 5);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.durationSec, 60);

  step = getNextCourtroomStep({ current_phase: 5, current_turn_team: 'A', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 5);
  assert.equal(step.nextTurnTeam, 'B');

  step = getNextCourtroomStep({ current_phase: 5, current_turn_team: 'B', turn_step: 1 }, settings);
  assert.equal(step.finishedDebate, true);
});

test('resolveStageAudioConfig handles custom per-stage Firestore tracks, fallbacks, and volume ducking', () => {
  const baseSettings = {
    ...DEFAULT_GAME_SETTINGS,
    music_enabled: 1,
    music_narration_id: 'track_narration_1',
    music_narration_mime: 'audio/mpeg',
    music_narration_chunks: 4,
    music_debate_id: '',
    music_verdict_id: 'track_verdict_2',
    music_verdict_mime: 'audio/wav',
    music_verdict_chunks: 2,
    music_vol_narration: 60,
    music_vol_debate: 15,
    music_vol_verdict: 55,
  };

  assert.deepEqual(resolveStageAudioConfig('narration', baseSettings), {
    enabled: true,
    trackId: 'track_narration_1',
    mime: 'audio/mpeg',
    chunkCount: 4,
    volume: 0.6,
  });

  assert.deepEqual(resolveStageAudioConfig('debate', baseSettings), {
    enabled: true,
    trackId: 'track_narration_1',
    mime: 'audio/mpeg',
    chunkCount: 4,
    volume: 0.15,
  });

  assert.deepEqual(resolveStageAudioConfig('verdict', baseSettings), {
    enabled: true,
    trackId: 'track_verdict_2',
    mime: 'audio/wav',
    chunkCount: 2,
    volume: 0.55,
  });

  assert.deepEqual(resolveStageAudioConfig('narration', { ...baseSettings, music_enabled: 0 }), {
    enabled: false,
    trackId: '',
    mime: '',
    chunkCount: 0,
    volume: 0,
  });
});

test('resolveDebateSubmissionState pauses turn timer for opponent narration and unlocks after completion', () => {
  const submission = resolveDebateSubmissionState({
    current_phase: 2,
    current_turn_team: 'A',
    turn_step: 0,
    speakerName: '@carlos',
    speakerTeam: 'A',
    messageId: 'msg_123',
    content: 'La legítima defensa fue proporcional ante el peligro.',
    wasCutOff: false,
    settings: DEFAULT_GAME_SETTINGS,
  });

  assert.equal(submission.finishedDebate, false);
  assert.equal(submission.current_phase, 2);
  assert.equal(submission.current_turn_team, 'B');
  assert.equal(submission.awaiting_turn_narration, true);
  assert.equal(submission.phase_ends_at, null);
  assert.equal(submission.narration_duration_sec, DEFAULT_GAME_SETTINGS.opening_sec);
  assert.ok(submission.narration_text.includes('La legítima defensa fue proporcional'));
  assert.ok(submission.narration_text.includes('Equipo B'));

  const unlocked = unlockTurnTimerAfterNarration(submission.narration_duration_sec, 1_000_000);
  assert.equal(unlocked.awaiting_turn_narration, false);
  assert.equal(unlocked.phase_ends_at, 1_000_000 + 75_000);
});

test('buildTurnNarrationPrompt includes AI Judge flash question when entering Phase 4', () => {
  const prompt = buildTurnNarrationPrompt({
    speakerName: '@maria',
    speakerTeam: 'B',
    content: 'No hubo peligro actual cuando disparó.',
    wasCutOff: true,
    nextPhase: 4,
    nextTurnTeam: 'A',
    judgeQuestion: '¿Cómo justifica el segundo disparo a distancia?',
  });

  assert.ok(prompt.includes('No hubo peligro actual'));
  assert.ok(prompt.includes('Juez Supremo: ¿Cómo justifica el segundo disparo a distancia?'));
  assert.ok(prompt.includes('Equipo A'));
});

test('detectValidAudioFormatClient validates RIFF WAVE headers and rejects non-audio', () => {
  const wav = new Uint8Array(16);
  wav.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
  wav.set([0x57, 0x41, 0x56, 0x45], 8); // WAVE
  assert.deepEqual(detectValidAudioFormatClient(wav, ''), { ext: 'wav', mime: 'audio/wav' });

  const junk = new Uint8Array(16).fill(0x41);
  assert.equal(detectValidAudioFormatClient(junk, 'text/plain'), null);
});

test('getDesignatedSpeakerForTurn rotates 2v2 co-litigants cleanly and stays deterministic for 1v1', () => {
  assert.equal(MAX_SKILLS_PER_DEBATE, 2);

  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '1v1',
      current_phase: 2,
      current_turn_team: 'A',
      turn_step: 0,
      teamAIds: ['uA1'],
      teamBIds: ['uB1'],
    }),
    'uA1'
  );

  // 2v2 Phase 2 (Apertura) -> slot 0
  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '2v2',
      current_phase: 2,
      current_turn_team: 'A',
      turn_step: 0,
      teamAIds: ['uA1', 'uA2'],
      teamBIds: ['uB1', 'uB2'],
    }),
    'uA1'
  );

  // 2v2 Phase 3 Round 1 (step 0/1) -> slot 1
  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '2v2',
      current_phase: 3,
      current_turn_team: 'B',
      turn_step: 1,
      teamAIds: ['uA1', 'uA2'],
      teamBIds: ['uB1', 'uB2'],
    }),
    'uB2'
  );

  // 2v2 Phase 3 Round 2 (step 2/3) -> slot 0
  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '2v2',
      current_phase: 3,
      current_turn_team: 'A',
      turn_step: 2,
      teamAIds: ['uA1', 'uA2'],
      teamBIds: ['uB1', 'uB2'],
    }),
    'uA1'
  );

  // 2v2 Phase 4 (Juez IA) -> slot 1, Phase 5 (Clausura) -> slot 0
  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '2v2',
      current_phase: 4,
      current_turn_team: 'A',
      turn_step: 0,
      teamAIds: ['uA1', 'uA2'],
      teamBIds: ['uB1', 'uB2'],
    }),
    'uA2'
  );
  assert.equal(
    getDesignatedSpeakerForTurn({
      mode: '2v2',
      current_phase: 5,
      current_turn_team: 'B',
      turn_step: 1,
      teamAIds: ['uA1', 'uA2'],
      teamBIds: ['uB1', 'uB2'],
    }),
    'uB1'
  );
});

test('selectRandomMatchGroup matches 1v1 and 2v2 waiting tickets, honors branches and filters stale tickets', () => {
  const now = 1_700_000_000_000;
  const me1v1 = {
    uid: 'me',
    username: 'me_lex',
    mode: '1v1' as const,
    legal_branch: 'Aleatoria',
    status: 'WAITING',
    updatedAtMs: now - 5_000,
  };
  const candidates = [
    { uid: 'stale', username: 'stale_u', mode: '1v1' as const, legal_branch: 'Penal', status: 'WAITING', updatedAtMs: now - 120_000 },
    { uid: 'wrong_mode', username: 'wm', mode: '2v2' as const, legal_branch: 'Penal', status: 'WAITING', updatedAtMs: now - 3_000 },
    { uid: 'peer1', username: 'peer1', mode: '1v1' as const, legal_branch: 'Penal', status: 'WAITING', updatedAtMs: now - 4_000 },
  ];

  assert.equal(canTicketsPair(me1v1, candidates[0], now), false);
  assert.equal(canTicketsPair(me1v1, candidates[1], now), false);
  assert.equal(canTicketsPair(me1v1, candidates[2], now), true);

  const group1v1 = selectRandomMatchGroup(me1v1, candidates, now);
  assert.ok(group1v1);
  assert.equal(group1v1.length, 1);
  assert.equal(group1v1[0].uid, 'peer1');
  assert.equal(resolveMatchedBranch([me1v1, ...group1v1]), 'Penal');

  const me2v2 = { ...me1v1, mode: '2v2' as const, legal_branch: 'Aleatoria' };
  const pool2v2 = [
    { uid: 'c1', username: 'c1', mode: '2v2' as const, legal_branch: 'Civil', status: 'WAITING', updatedAtMs: now - 9_000 },
    { uid: 'p1', username: 'p1', mode: '2v2' as const, legal_branch: 'Penal', status: 'WAITING', updatedAtMs: now - 8_000 },
    { uid: 'p2', username: 'p2', mode: '2v2' as const, legal_branch: 'Penal', status: 'WAITING', updatedAtMs: now - 7_000 },
    { uid: 'p3', username: 'p3', mode: '2v2' as const, legal_branch: 'Aleatoria', status: 'WAITING', updatedAtMs: now - 6_000 },
  ];

  const group2v2 = selectRandomMatchGroup(me2v2, pool2v2, now);
  assert.ok(group2v2);
  assert.equal(group2v2.length, 3);
  assert.deepEqual(group2v2.map((x) => x.uid), ['p1', 'p2', 'p3']);
  assert.equal(resolveMatchedBranch([me2v2, ...group2v2]), 'Penal');
});

test('getTournamentRoundLabel and buildWhatsAppEventUrl format cleanly', () => {
  assert.equal(getTournamentRoundLabel(3, 1), 'Gran Final');
  assert.equal(getTournamentRoundLabel(2, 2), 'Semifinales');
  assert.equal(getTournamentRoundLabel(1, 4), 'Cuartos de Final');
  assert.equal(getTournamentRoundLabel(1, 8), 'Octavos de Final');

  const url = buildWhatsAppEventUrl('+51 986 460 981', '@litigante_top', 'Copa Constitucional 2026');
  assert.ok(url.startsWith('https://wa.me/51986460981?text='));
  assert.ok(decodeURIComponent(url).includes('Copa Constitucional 2026'));
  assert.ok(decodeURIComponent(url).includes('@litigante_top'));
});

test('validatePhoneNumber and validateWhatsAppGroupUrl enforce clean constraints', () => {
  const p1 = validatePhoneNumber(' +51 986 460 981 ');
  assert.equal(p1.valid, true);
  assert.equal(p1.normalized, '+51986460981');
  assert.equal(validatePhoneNumber('123').valid, false);

  assert.equal(validateWhatsAppGroupUrl('').valid, true);
  assert.equal(validateWhatsAppGroupUrl('').normalized, '');

  const g1 = validateWhatsAppGroupUrl('https://chat.whatsapp.com/AbCdEf123456');
  assert.equal(g1.valid, true);
  assert.equal(g1.normalized, 'https://chat.whatsapp.com/AbCdEf123456');
  assert.equal(validateWhatsAppGroupUrl('http://chat.whatsapp.com/abc').valid, false);
  assert.equal(validateWhatsAppGroupUrl('no-es-url').valid, false);
});

test('buildAdminPlatformAnalytics computes user, rank, branch, mode and event metrics accurately', () => {
  const analytics = buildAdminPlatformAnalytics(
    [
      { role: 'ADMIN', username: 'sirio24', full_name: 'Admin', points: 9999, rank_title: 'Magistrado Supremo', is_premium: 1, is_banned: 0, online: true },
      { role: 'USER', username: 'carlos', full_name: 'Carlos', points: 250, rank_title: 'Practicante Preprofesional', is_premium: 1, is_banned: 0, online: true },
      { role: 'USER', username: 'maria', full_name: 'Maria', points: 1050, rank_title: 'Abogado Litigante', is_premium: 0, is_banned: 0, online: false },
    ],
    [
      { mode: '1v1', legal_branch: 'Penal', status: 'FINISHED', match_kind: 'STANDARD' },
      { mode: '2v2', legal_branch: 'Constitucional', status: 'ACTIVE', match_kind: 'RANDOM' },
      { mode: '1v1', legal_branch: 'Penal', status: 'FINISHED', match_kind: 'EVENT' },
    ],
    [
      { is_active: true, status: 'REGISTRATION' },
      { is_active: true, status: 'FINISHED' },
    ]
  );

  assert.equal(analytics.totalUsers, 2);
  assert.equal(analytics.activeOnlineUsers, 1);
  assert.equal(analytics.premiumUsers, 1);
  assert.equal(analytics.avgPoints, 650);
  assert.equal(analytics.totalMatches, 3);
  assert.equal(analytics.finishedMatches, 2);
  assert.equal(analytics.matches1v1, 2);
  assert.equal(analytics.matches2v2, 1);
  assert.equal(analytics.randomMatches, 1);
  assert.equal(analytics.eventMatches, 1);
  assert.equal(analytics.activeEvents, 1);
  assert.equal(analytics.topLitigants[0].username, 'maria');
  const penal = analytics.branchDistribution.find((b) => b.branch === 'Penal');
  assert.equal(penal?.count, 2);
  assert.equal(penal?.percent, 67);

  // Cancelled special events are excluded from activeEvents
  const analyticsWithCancelled = buildAdminPlatformAnalytics(
    [],
    [],
    [
      { is_active: true, status: 'REGISTRATION' },
      { is_active: true, status: 'CANCELLED' },
    ]
  );
  assert.equal(analyticsWithCancelled.activeEvents, 1);
  assert.equal(analyticsWithCancelled.totalEvents, 2);

  // Fallback analytics insight always returns plain Spanish voice script, recommendations, and event ideas
  const fallback = buildFallbackAnalyticsInsight(analytics);
  assert.ok(fallback.interpretacion_estadistica.includes('2 litigantes registrados'));
  assert.ok(fallback.guion_narrador.includes('Bienvenido al panel administrativo'));
  assert.equal(fallback.recomendaciones_diarias.length, 4);
  assert.equal(fallback.ideas_eventos_especiales.length, 2);
});

test('validateFeedbackPayload and validateAnnouncementPayload enforce bounds and categories', () => {
  const badFb = validateFeedbackPayload({
    category: 'QUEJA',
    subject: 'A',
    message: 'Hola',
  });
  assert.equal(badFb.valid, false);

  const okFb = validateFeedbackPayload({
    category: 'QUEJA',
    subject: '  Problema con sala  ',
    message: '  Cuando terminó el reloj en 2v2 no avanzó inmediatamente.  ',
  });
  assert.equal(okFb.valid, true);
  assert.equal(okFb.category, 'QUEJA');
  assert.equal(okFb.subject, 'Problema con sala');

  assert.equal(validateAnnouncementPayload({ title: 'Hi', body: 'Contenido largo' }).valid, false);
  const okAnn = validateAnnouncementPayload({
    title: '  Nuevo Torneo Constitucional  ',
    body: '  Las inscripciones estarán abiertas hasta este sábado por la noche.  ',
  });
  assert.equal(okAnn.valid, true);
  assert.equal(okAnn.title, 'Nuevo Torneo Constitucional');
});




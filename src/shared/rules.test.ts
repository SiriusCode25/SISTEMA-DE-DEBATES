import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPointsDelta,
  buildWhatsAppPremiumUrl,
  buildWhatsAppUnbanUrl,
  calculateRankTitle,
  getNextCourtroomStep,
  getNextRankInfo,
  isUserOnline,
  resolveStageAudioConfig,
  validatePassword,
  validateUsername,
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

test('validateUsername and validatePassword enforce clean rules', () => {
  const u1 = validateUsername('@Carlos_Lex');
  assert.equal(u1.valid, true);
  assert.equal(u1.normalized, 'carlos_lex');

  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('bad user!').valid, false);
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

test('isUserOnline detects 30s presence window from SQLite UTC timestamp', () => {
  const now = Date.UTC(2026, 11, 14, 18, 0, 30);
  assert.equal(isUserOnline('2026-12-14 18:00:10', now), true);
  assert.equal(isUserOnline('2026-12-14 17:59:50', now), false);
  assert.equal(isUserOnline(null, now), false);
});

test('getNextCourtroomStep transitions cleanly across all 5 phases and 2 debate rounds', () => {
  const settings = {
    intro_sec: 40,
    opening_sec: 75,
    debate_sec: 90,
    judge_q_sec: 45,
    closing_sec: 60,
  };

  // Phase 1 -> Phase 2 A
  let step = getNextCourtroomStep({ current_phase: 1, current_turn_team: 'ALL', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 2);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.durationSec, 75);

  // Phase 2 A -> Phase 2 B
  step = getNextCourtroomStep({ current_phase: 2, current_turn_team: 'A', turn_step: 0 }, settings);
  assert.equal(step.nextPhase, 2);
  assert.equal(step.nextTurnTeam, 'B');

  // Phase 2 B -> Phase 3 Round 1 A
  step = getNextCourtroomStep({ current_phase: 2, current_turn_team: 'B', turn_step: 1 }, settings);
  assert.equal(step.nextPhase, 3);
  assert.equal(step.nextTurnTeam, 'A');
  assert.equal(step.nextTurnStep, 0);
  assert.equal(step.durationSec, 90);

  // Phase 3 R1 A -> R1 B -> R2 A -> R2 B -> Phase 4 A (requires Judge Question)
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

  // Phase 4 A -> Phase 4 B -> Phase 5 A -> Phase 5 B -> Finished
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

test('resolveStageAudioConfig handles custom per-stage tracks, fallbacks, and volume ducking', () => {
  const baseSettings = {
    music_enabled: 1,
    music_narration_url: '/api/audio/track_narration_1_abcd.mp3',
    music_debate_url: '',
    music_verdict_url: '/api/audio/track_verdict_2_ef12.mp3',
    music_vol_narration: 60,
    music_vol_debate: 15,
    music_vol_verdict: 55,
  };

  assert.deepEqual(resolveStageAudioConfig('narration', baseSettings), {
    enabled: true,
    url: '/api/audio/track_narration_1_abcd.mp3',
    volume: 0.6,
  });

  // Debate falls back to narration track if no custom debate track uploaded, at reduced volume
  assert.deepEqual(resolveStageAudioConfig('debate', baseSettings), {
    enabled: true,
    url: '/api/audio/track_narration_1_abcd.mp3',
    volume: 0.15,
  });

  // Verdict uses its own custom track and returns to normal volume
  assert.deepEqual(resolveStageAudioConfig('verdict', baseSettings), {
    enabled: true,
    url: '/api/audio/track_verdict_2_ef12.mp3',
    volume: 0.55,
  });

  // Disabled global music returns enabled: false
  assert.deepEqual(resolveStageAudioConfig('narration', { ...baseSettings, music_enabled: 0 }), {
    enabled: false,
    url: '',
    volume: 0,
  });
});

// Tests für die Team-Struktur (shared/structure.ts). Laufen ohne Server und Datenbank: `npm test`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkStructure, presetCopy, REVIEW_DAYS_DEFAULT, reviewDaysOf, reviewOverdue, structureBrief } from '../shared/structure.ts';

const DAY = 86_400_000;
const now = Date.UTC(2026, 10, 25);

test('Prüfvermerk: ohne Einstellung gilt die Standardfrist', () => {
  const s = presetCopy('software');
  assert.equal(s.reviewDays, undefined);
  assert.equal(reviewDaysOf(s), REVIEW_DAYS_DEFAULT);
  assert.equal(reviewDaysOf(null), REVIEW_DAYS_DEFAULT);
  assert.equal(structureBrief(s).review_after_days, REVIEW_DAYS_DEFAULT);
});

test('Prüfvermerk: veraltet erst nach Ablauf der Frist, 0 heißt nie', () => {
  const s = { ...presetCopy('software'), reviewDays: 30 };
  assert.equal(reviewOverdue(now - 29 * DAY, s, now), false);
  assert.equal(reviewOverdue(now - 31 * DAY, s, now), true);
  assert.equal(reviewOverdue(now - 3000 * DAY, { ...s, reviewDays: 0 }, now), false);
  // Ohne Prüfvermerk gibt es nichts, was veralten könnte
  assert.equal(reviewOverdue(undefined, s, now), false);
  assert.equal(reviewOverdue(0, s, now), false);
});

test('Prüfvermerk: die Frist übersteht das Prüfen der Struktur, Unsinn wird abgelehnt', () => {
  const base = presetCopy('game');
  assert.equal(checkStructure({ ...base, reviewDays: 180 }).value?.reviewDays, 180);
  assert.equal(checkStructure({ ...base, reviewDays: 0 }).value?.reviewDays, 0);
  assert.equal(checkStructure(base).value?.reviewDays, undefined);
  assert.equal(checkStructure({ ...base, reviewDays: null }).value?.reviewDays, undefined);
  assert.ok(checkStructure({ ...base, reviewDays: -5 }).error);
  assert.ok(checkStructure({ ...base, reviewDays: 2.5 }).error);
  assert.ok(checkStructure({ ...base, reviewDays: 99999 }).error);
  // Vorlage bleibt Vorlage: Die Frist gehört nicht zum Wortschatz
  assert.equal(checkStructure({ ...base, reviewDays: 60 }).value?.preset, 'game');
});

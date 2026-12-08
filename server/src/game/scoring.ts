import type { PointsMode } from '../quizzes/quiz.types.js';

export const BASE_POINTS = 1000;
export const STREAK_STEP = 100;
export const STREAK_CAP = 500;

/**
 * Pontos de uma resposta certa: metade do valor é garantida, a outra metade
 * cai linearmente com o tempo gasto. Respondeu no instante 0 → 1000;
 * no último milissegundo → 500. Resposta errada → 0.
 */
export function answerPoints(correct: boolean, elapsedMs: number, limitMs: number, mode: PointsMode): number {
  if (!correct || mode === 'none') return 0;
  const ratio = Math.min(Math.max(elapsedMs / limitMs, 0), 1);
  const base = mode === 'double' ? BASE_POINTS * 2 : BASE_POINTS;
  return Math.round(base * (1 - ratio / 2));
}

/** Bônus por sequência de acertos: a partir do 2º acerto seguido, +100 por acerto, até +500. */
export function streakBonus(streak: number, mode: PointsMode): number {
  if (streak < 2 || mode === 'none') return 0;
  return Math.min((streak - 1) * STREAK_STEP, STREAK_CAP);
}

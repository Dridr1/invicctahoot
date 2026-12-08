/** Espelho dos estados que o servidor envia (server/src/game/game.ts). */
export type Phase = 'lobby' | 'intro' | 'question' | 'reveal' | 'leaderboard' | 'podium';
export type PointsMode = 'standard' | 'double' | 'none';

export interface QuestionView {
  text: string;
  options: { index: number; text: string }[];
  timeLimit: number;
  points: PointsMode;
  correct: number | null;
}

export interface LeaderRow {
  id: string;
  name: string;
  score: number;
  rank: number;
  prevRank: number | null;
  gained: number;
  streak: number;
}

export interface HostState {
  role: 'host';
  code: string;
  title: string;
  phase: Phase;
  questionIndex: number;
  questionCount: number;
  isLast: boolean;
  remainingMs: number | null;
  question: QuestionView | null;
  answeredCount: number;
  playerCount: number;
  players: { id: string; name: string; connected: boolean }[] | null;
  distribution: number[] | null;
  leaderboard: LeaderRow[] | null;
}

export interface QuestionResult {
  answered: boolean;
  choice: number | null;
  correct: boolean;
  points: number;
  bonus: number;
}

export interface PlayerState {
  role: 'player';
  code: string;
  title: string;
  phase: Phase;
  questionIndex: number;
  questionCount: number;
  remainingMs: number | null;
  question: QuestionView | null;
  answered: number | null;
  me: { id: string; name: string; score: number; streak: number; rank: number };
  playerCount: number;
  result: QuestionResult | null;
  behind: { name: string; gap: number } | null;
}

export interface Question {
  id: string;
  text: string;
  options: string[];
  correct: number;
  timeLimit: number;
  points: PointsMode;
}

export interface Quiz {
  id: string;
  title: string;
  questions: Question[];
  createdAt: string;
  updatedAt: string;
}

export interface QuizSummary {
  id: string;
  title: string;
  questionCount: number;
  updatedAt: string;
}

export type Ack = { ok: true; [k: string]: unknown } | { ok: false; error: string };

export type PointsMode = 'standard' | 'double' | 'none';

export interface Question {
  id: string;
  text: string;
  /** Sempre 4 posições; alternativas vazias não aparecem no jogo (mínimo 2 preenchidas). */
  options: string[];
  /** Índice da alternativa correta (0–3). */
  correct: number;
  /** Tempo para responder, em segundos. */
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

export const TIME_LIMITS = [5, 10, 20, 30, 60, 90, 120] as const;

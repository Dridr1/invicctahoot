import { randomUUID } from 'node:crypto';
import { TIME_LIMITS, type PointsMode, type Question } from './quiz.types.js';

export const LIMITS = { title: 120, question: 240, option: 90, questions: 100 } as const;

export interface QuizInput {
  title: string;
  questions: Question[];
}

const POINTS: PointsMode[] = ['standard', 'double', 'none'];

function text(v: unknown, max: number) {
  return typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '';
}

/** Valida e normaliza o quiz vindo do editor. Retorna a lista de problemas ou o quiz limpo. */
export function parseQuiz(body: unknown): { ok: true; value: QuizInput } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  const b = (body ?? {}) as Record<string, unknown>;
  const title = text(b.title, LIMITS.title);
  if (!title) errors.push('Dê um título ao quiz.');
  const raw = Array.isArray(b.questions) ? b.questions : [];
  if (raw.length === 0) errors.push('Adicione pelo menos uma pergunta.');
  if (raw.length > LIMITS.questions) errors.push(`No máximo ${LIMITS.questions} perguntas.`);

  const questions: Question[] = raw.slice(0, LIMITS.questions).map((rq, i) => {
    const q = (rq ?? {}) as Record<string, unknown>;
    const n = i + 1;
    const qText = text(q.text, LIMITS.question);
    if (!qText) errors.push(`Pergunta ${n}: escreva o enunciado.`);
    const rawOpts = Array.isArray(q.options) ? q.options : [];
    const options = [0, 1, 2, 3].map((k) => text(rawOpts[k], LIMITS.option));
    const filled = options.filter(Boolean).length;
    if (filled < 2) errors.push(`Pergunta ${n}: preencha pelo menos 2 alternativas.`);
    const correct = Number(q.correct);
    if (!Number.isInteger(correct) || correct < 0 || correct > 3 || !options[correct]) {
      errors.push(`Pergunta ${n}: marque qual alternativa é a correta.`);
    }
    const timeLimit = (TIME_LIMITS as readonly number[]).includes(Number(q.timeLimit)) ? Number(q.timeLimit) : 20;
    const points = POINTS.includes(q.points as PointsMode) ? (q.points as PointsMode) : 'standard';
    const id = typeof q.id === 'string' && /^[\w-]{1,64}$/.test(q.id) ? q.id : randomUUID();
    return { id, text: qText, options, correct, timeLimit, points };
  });

  return errors.length ? { ok: false, errors } : { ok: true, value: { title, questions } };
}

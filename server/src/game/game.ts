import { randomBytes, randomUUID } from 'node:crypto';
import type { Question, Quiz } from '../quizzes/quiz.types.js';
import { answerPoints, streakBonus } from './scoring.js';

export type Phase = 'lobby' | 'intro' | 'question' | 'reveal' | 'leaderboard' | 'podium';

/** Tempo em que a pergunta aparece sozinha, antes de liberar as alternativas. */
export const INTRO_MS = 4000;
export const NAME_MAX = 20;
export const MAX_PLAYERS = 300;
/** Tolerância para respostas que saíram do celular no último instante. */
export const GRACE_MS = 400;

export interface QuestionResult {
  answered: boolean;
  choice: number | null;
  correct: boolean;
  points: number;
  bonus: number;
}

export interface Player {
  id: string;
  token: string;
  name: string;
  joinedAt: number;
  score: number;
  streak: number;
  connected: boolean;
  /** Colocação antes da última pergunta, para mostrar quem subiu. */
  prevRank: number | null;
  last: QuestionResult | null;
}

interface Answer {
  choice: number;
  elapsedMs: number;
}

export type JoinError = 'name-empty' | 'name-taken' | 'game-over' | 'game-full';
export type AnswerOutcome = 'ok' | 'closed' | 'duplicate' | 'invalid';

export function normalizeName(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, NAME_MAX);
}

/** Alternativas que aparecem no jogo: as preenchidas, mantendo a posição (e o formato) original. */
export function visibleOptions(q: Question) {
  return q.options
    .map((text, index) => ({ index, text: text.trim() }))
    .filter((o) => o.text.length > 0);
}

export interface GameSnapshot {
  code: string;
  quiz: Quiz;
  hostToken: string;
  createdAt: number;
  phase: Phase;
  index: number;
  phaseStartedAt: number;
  phaseEndsAt: number | null;
  lastActivity: number;
  players: Player[];
  answers: [string, Answer][];
}

export class Game {
  hostToken = randomBytes(18).toString('base64url');
  createdAt: number;
  phase: Phase = 'lobby';
  index = -1;
  phaseStartedAt: number;
  phaseEndsAt: number | null = null;
  lastActivity: number;
  readonly players = new Map<string, Player>();
  private answers = new Map<string, Answer>();

  constructor(
    readonly code: string,
    readonly quiz: Quiz,
    now: number,
  ) {
    this.createdAt = now;
    this.phaseStartedAt = now;
    this.lastActivity = now;
  }

  /** Estado completo, para gravar no banco e sobreviver a um reinício do servidor. */
  snapshot(): GameSnapshot {
    return {
      code: this.code,
      quiz: this.quiz,
      hostToken: this.hostToken,
      createdAt: this.createdAt,
      phase: this.phase,
      index: this.index,
      phaseStartedAt: this.phaseStartedAt,
      phaseEndsAt: this.phaseEndsAt,
      lastActivity: this.lastActivity,
      players: [...this.players.values()],
      answers: [...this.answers.entries()],
    };
  }

  static restore(s: GameSnapshot): Game {
    const g = new Game(s.code, s.quiz, s.createdAt);
    g.hostToken = s.hostToken;
    g.phase = s.phase;
    g.index = s.index;
    g.phaseStartedAt = s.phaseStartedAt;
    g.phaseEndsAt = s.phaseEndsAt;
    g.lastActivity = s.lastActivity;
    // Ninguém está conectado logo após o reinício; cada um volta pelo próprio token.
    for (const p of s.players) g.players.set(p.id, { ...p, connected: false });
    for (const [id, a] of s.answers) g.answers.set(id, a);
    return g;
  }

  get question(): Question | null {
    return this.quiz.questions[this.index] ?? null;
  }

  get isLastQuestion() {
    return this.index >= this.quiz.questions.length - 1;
  }

  join(rawName: unknown, now: number): Player | JoinError {
    const name = normalizeName(rawName);
    if (!name) return 'name-empty';
    if (this.phase === 'podium') return 'game-over';
    if (this.players.size >= MAX_PLAYERS) return 'game-full';
    const key = name.toLocaleLowerCase('pt-BR');
    for (const p of this.players.values()) {
      if (p.name.toLocaleLowerCase('pt-BR') === key) return 'name-taken';
    }
    const player: Player = {
      id: randomUUID(),
      token: randomBytes(18).toString('base64url'),
      name,
      joinedAt: now,
      score: 0,
      streak: 0,
      connected: true,
      prevRank: null,
      last: null,
    };
    this.players.set(player.id, player);
    this.lastActivity = now;
    return player;
  }

  findByToken(token: unknown): Player | undefined {
    if (typeof token !== 'string') return undefined;
    for (const p of this.players.values()) if (p.token === token) return p;
    return undefined;
  }

  kick(playerId: string) {
    this.answers.delete(playerId);
    return this.players.delete(playerId);
  }

  private setPhase(phase: Phase, now: number, durationMs: number | null = null) {
    this.phase = phase;
    this.phaseStartedAt = now;
    this.phaseEndsAt = durationMs === null ? null : now + durationMs;
    this.lastActivity = now;
  }

  /** lobby → intro da 1ª pergunta. */
  start(now: number) {
    if (this.phase !== 'lobby' || this.quiz.questions.length === 0) return false;
    this.index = 0;
    this.setPhase('intro', now, INTRO_MS);
    return true;
  }

  /** intro → pergunta aberta para respostas. */
  openQuestion(now: number) {
    if (this.phase !== 'intro' || !this.question) return false;
    this.answers.clear();
    this.setPhase('question', now, this.question.timeLimit * 1000);
    return true;
  }

  answer(playerId: string, choice: unknown, now: number): AnswerOutcome {
    const q = this.question;
    if (this.phase !== 'question' || !q || this.phaseEndsAt === null) return 'closed';
    if (!this.players.has(playerId)) return 'invalid';
    if (this.answers.has(playerId)) return 'duplicate';
    if (typeof choice !== 'number' || !visibleOptions(q).some((o) => o.index === choice)) return 'invalid';
    if (now > this.phaseEndsAt + GRACE_MS) return 'closed';
    this.answers.set(playerId, { choice, elapsedMs: now - this.phaseStartedAt });
    this.lastActivity = now;
    return 'ok';
  }

  get answeredCount() {
    return this.answers.size;
  }

  /** Todos os jogadores conectados já responderam (encerra o tempo antes). */
  allAnswered() {
    let online = 0;
    for (const p of this.players.values()) {
      if (!p.connected) continue;
      online++;
      if (!this.answers.has(p.id)) return false;
    }
    return online > 0;
  }

  /** pergunta → revelação: calcula os pontos de todos. */
  closeQuestion(now: number) {
    const q = this.question;
    if (this.phase !== 'question' || !q) return false;
    const before = this.rankMap();
    const limitMs = q.timeLimit * 1000;
    for (const p of this.players.values()) {
      p.prevRank = before.get(p.id) ?? null;
      const a = this.answers.get(p.id);
      if (!a) {
        p.streak = 0;
        p.last = { answered: false, choice: null, correct: false, points: 0, bonus: 0 };
        continue;
      }
      const correct = a.choice === q.correct;
      p.streak = correct ? p.streak + 1 : 0;
      const points = answerPoints(correct, a.elapsedMs, limitMs, q.points);
      const bonus = correct ? streakBonus(p.streak, q.points) : 0;
      p.score += points + bonus;
      p.last = { answered: true, choice: a.choice, correct, points, bonus };
    }
    this.setPhase('reveal', now);
    return true;
  }

  /** Avanço pelo apresentador: revelação → placar → próxima pergunta … → pódio. */
  next(now: number) {
    switch (this.phase) {
      case 'reveal':
        this.setPhase(this.isLastQuestion ? 'podium' : 'leaderboard', now);
        return true;
      case 'leaderboard':
        this.index++;
        this.setPhase('intro', now, INTRO_MS);
        return true;
      default:
        return false;
    }
  }

  ranking(): Player[] {
    return [...this.players.values()].sort((a, b) => b.score - a.score || a.joinedAt - b.joinedAt);
  }

  private rankMap() {
    return new Map(this.ranking().map((p, i) => [p.id, i + 1]));
  }

  private remaining(now: number) {
    return this.phaseEndsAt === null ? null : Math.max(0, this.phaseEndsAt - now);
  }

  private questionView(withAnswer: boolean) {
    const q = this.question;
    if (!q || this.phase === 'lobby' || this.phase === 'podium') return null;
    return {
      text: q.text,
      options: visibleOptions(q),
      timeLimit: q.timeLimit,
      points: q.points,
      correct: withAnswer ? q.correct : null,
    };
  }

  hostView(now: number) {
    const revealed = this.phase === 'reveal' || this.phase === 'leaderboard';
    const ranking = this.ranking();
    let distribution: number[] | null = null;
    if (this.phase === 'reveal') {
      distribution = [0, 0, 0, 0];
      for (const p of this.players.values()) if (p.last?.choice != null) distribution[p.last.choice]++;
    }
    return {
      role: 'host' as const,
      code: this.code,
      title: this.quiz.title,
      phase: this.phase,
      questionIndex: this.index,
      questionCount: this.quiz.questions.length,
      isLast: this.isLastQuestion,
      remainingMs: this.remaining(now),
      question: this.questionView(revealed),
      answeredCount: this.answeredCount,
      playerCount: this.players.size,
      players:
        this.phase === 'lobby'
          ? [...this.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected }))
          : null,
      distribution,
      leaderboard:
        this.phase === 'leaderboard' || this.phase === 'podium'
          ? ranking.slice(0, this.phase === 'podium' ? 10 : 5).map((p, i) => ({
              id: p.id,
              name: p.name,
              score: p.score,
              rank: i + 1,
              prevRank: p.prevRank,
              gained: p.last ? p.last.points + p.last.bonus : 0,
              streak: p.streak,
            }))
          : null,
    };
  }

  playerView(playerId: string, now: number) {
    const me = this.players.get(playerId);
    if (!me) return null;
    const ranking = this.ranking();
    const rank = ranking.findIndex((p) => p.id === playerId) + 1;
    const revealed = this.phase === 'reveal' || this.phase === 'leaderboard';
    const ahead = rank > 1 ? ranking[rank - 2] : null;
    return {
      role: 'player' as const,
      code: this.code,
      title: this.quiz.title,
      phase: this.phase,
      questionIndex: this.index,
      questionCount: this.quiz.questions.length,
      remainingMs: this.remaining(now),
      question: this.questionView(revealed),
      answered: this.phase === 'question' ? (this.answers.get(playerId)?.choice ?? null) : null,
      me: { id: me.id, name: me.name, score: me.score, streak: me.streak, rank },
      playerCount: this.players.size,
      result: revealed || this.phase === 'podium' ? me.last : null,
      behind: ahead && revealed ? { name: ahead.name, gap: ahead.score - me.score } : null,
    };
  }
}

export type HostView = ReturnType<Game['hostView']>;
export type PlayerView = NonNullable<ReturnType<Game['playerView']>>;

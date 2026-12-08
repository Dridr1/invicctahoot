import { describe, expect, it } from 'vitest';
import type { Quiz } from '../quizzes/quiz.types.js';
import { parseQuiz } from '../quizzes/validate.js';
import { GRACE_MS, Game, INTRO_MS, type Player } from './game.js';
import { answerPoints, streakBonus } from './scoring.js';

const quiz: Quiz = {
  id: 'q',
  title: 'Teste',
  createdAt: '',
  updatedAt: '',
  questions: [
    { id: '1', text: 'A?', options: ['a', 'b', 'c', 'd'], correct: 0, timeLimit: 20, points: 'standard' },
    { id: '2', text: 'B?', options: ['a', 'b', '', ''], correct: 1, timeLimit: 10, points: 'double' },
    { id: '3', text: 'C?', options: ['a', 'b', 'c', ''], correct: 2, timeLimit: 10, points: 'standard' },
  ],
};

function setup() {
  const g = new Game('123456', structuredClone(quiz), 0);
  const ana = g.join('Ana', 0) as Player;
  const bia = g.join('Bia', 0) as Player;
  return { g, ana, bia };
}

/** Leva a partida até a pergunta aberta e devolve o instante em que ela abriu. */
function open(g: Game, t: number) {
  if (g.phase === 'lobby') g.start(t);
  else g.next(t);
  expect(g.phase).toBe('intro');
  g.openQuestion(t + INTRO_MS);
  return t + INTRO_MS;
}

describe('pontuação', () => {
  it('vale 1000 no instante zero e 500 no fim do tempo', () => {
    expect(answerPoints(true, 0, 20000, 'standard')).toBe(1000);
    expect(answerPoints(true, 20000, 20000, 'standard')).toBe(500);
    expect(answerPoints(true, 10000, 20000, 'standard')).toBe(750);
    expect(answerPoints(true, 25000, 20000, 'standard')).toBe(500);
  });
  it('dobra, zera e não pontua erro', () => {
    expect(answerPoints(true, 0, 10000, 'double')).toBe(2000);
    expect(answerPoints(true, 0, 10000, 'none')).toBe(0);
    expect(answerPoints(false, 0, 10000, 'standard')).toBe(0);
  });
  it('bônus de sequência começa no 2º acerto e para em 500', () => {
    expect([1, 2, 3, 6, 10].map((s) => streakBonus(s, 'standard'))).toEqual([0, 100, 200, 500, 500]);
  });
});

describe('partida', () => {
  it('não deixa repetir nome (sem diferenciar maiúsculas) nem nome vazio', () => {
    const { g } = setup();
    expect(g.join('  ana ', 1)).toBe('name-taken');
    expect(g.join('   ', 1)).toBe('name-empty');
    expect((g.join('Caio   Silva', 1) as Player).name).toBe('Caio Silva');
  });

  it('quem responde mais rápido ganha mais; quem erra ou não responde fica com 0', () => {
    const { g, ana, bia } = setup();
    const t = open(g, 0);
    expect(g.answer(ana.id, 0, t + 2000)).toBe('ok');
    expect(g.answer(bia.id, 1, t + 1000)).toBe('ok');
    expect(g.allAnswered()).toBe(true);
    g.closeQuestion(t + 2000);
    expect(ana.score).toBe(950);
    expect(bia.score).toBe(0);
    expect(g.hostView(t).distribution).toEqual([1, 1, 0, 0]);
  });

  it('recusa resposta repetida, fora do tempo ou em alternativa vazia', () => {
    const { g, ana, bia } = setup();
    let t = open(g, 0);
    expect(g.answer(ana.id, 0, t)).toBe('ok');
    expect(g.answer(ana.id, 1, t)).toBe('duplicate');
    expect(g.answer(bia.id, 0, t + 20000 + GRACE_MS + 1)).toBe('closed');
    g.closeQuestion(t + 20000);
    g.next(t + 21000);
    t = open(g, t + 22000); // pergunta 2: só 2 alternativas preenchidas
    expect(g.answer(bia.id, 2, t)).toBe('invalid');
    expect(g.hostView(t).question?.options.map((o) => o.index)).toEqual([0, 1]);
  });

  it('aplica pontos em dobro e bônus de sequência', () => {
    const { g, ana } = setup();
    let t = open(g, 0);
    g.answer(ana.id, 0, t);
    g.closeQuestion(t + 1);
    g.next(t + 2); // placar
    t = open(g, t + 3);
    g.answer(ana.id, 1, t);
    g.closeQuestion(t + 1);
    expect(ana.streak).toBe(2);
    expect(ana.last).toMatchObject({ correct: true, points: 2000, bonus: 100 });
    expect(ana.score).toBe(3100);
  });

  it('termina no pódio depois da última pergunta', () => {
    const { g, ana } = setup();
    let t = 0;
    for (let i = 0; i < 3; i++) {
      t = open(g, t + 10);
      g.answer(ana.id, quiz.questions[i].correct, t);
      g.closeQuestion(t + 5);
      g.next(t + 6);
    }
    expect(g.phase).toBe('podium');
    expect(g.hostView(t).leaderboard?.[0]).toMatchObject({ name: 'Ana', rank: 1 });
    expect(g.join('Atrasado', t)).toBe('game-over');
  });

  it('sobrevive a snapshot → JSON → restauração no meio da pergunta', () => {
    const { g, ana, bia } = setup();
    const t = open(g, 0);
    g.answer(ana.id, 0, t + 500);
    const back = Game.restore(JSON.parse(JSON.stringify(g.snapshot())));
    expect(back.phase).toBe('question');
    expect(back.findByToken(bia.token)?.connected).toBe(false);
    expect(back.answer(ana.id, 0, t + 600)).toBe('duplicate');
    expect(back.answer(bia.id, 0, t + 1000)).toBe('ok');
    back.closeQuestion(t + 2000);
    expect(back.players.get(ana.id)?.score).toBe(988);
    expect(back.hostToken).toBe(g.hostToken);
  });
});

describe('validação do quiz', () => {
  it('exige título, 2 alternativas e a correta preenchida', () => {
    const r = parseQuiz({ title: ' ', questions: [{ text: 'x', options: ['a', '', '', ''], correct: 1 }] });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors).toHaveLength(3);
  });
  it('normaliza tempo e modo de pontos inválidos', () => {
    const r = parseQuiz({ title: 'T', questions: [{ text: 'x', options: ['a', 'b'], correct: 1, timeLimit: 7, points: 'x' }] });
    expect(r.ok && r.value.questions[0]).toMatchObject({ timeLimit: 20, points: 'standard', options: ['a', 'b', '', ''] });
  });
});

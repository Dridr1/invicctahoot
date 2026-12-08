import { Injectable, OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { DbService } from '../db.service.js';
import type { Quiz } from './quiz.types.js';
import type { QuizInput } from './validate.js';

@Injectable()
export class QuizzesService implements OnModuleInit {
  constructor(private readonly dbs: DbService) {}

  onModuleInit() {
    const row = this.dbs.db.prepare('SELECT COUNT(*) AS n FROM quizzes').get() as { n: number };
    if (row.n === 0) this.create(SAMPLE);
  }

  list(): Quiz[] {
    const rows = this.dbs.db.prepare('SELECT data FROM quizzes ORDER BY updated_at DESC').all() as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as Quiz);
  }

  get(id: string): Quiz | null {
    const row = this.dbs.db.prepare('SELECT data FROM quizzes WHERE id = ?').get(id) as { data: string } | undefined;
    return row ? (JSON.parse(row.data) as Quiz) : null;
  }

  create(input: QuizInput): Quiz {
    const now = new Date().toISOString();
    const quiz: Quiz = { id: randomUUID(), ...input, createdAt: now, updatedAt: now };
    this.save(quiz);
    return quiz;
  }

  update(id: string, input: QuizInput): Quiz | null {
    const old = this.get(id);
    if (!old) return null;
    const quiz: Quiz = { ...old, ...input, updatedAt: new Date().toISOString() };
    this.save(quiz);
    return quiz;
  }

  remove(id: string): boolean {
    return this.dbs.db.prepare('DELETE FROM quizzes WHERE id = ?').run(id).changes > 0;
  }

  private save(q: Quiz) {
    this.dbs.db
      .prepare(
        'INSERT INTO quizzes (id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      )
      .run(q.id, JSON.stringify(q), q.updatedAt);
  }
}

const q = (text: string, options: string[], correct: number, timeLimit = 20) => ({
  id: randomUUID(),
  text,
  options,
  correct,
  timeLimit,
  points: 'standard' as const,
});

/** Quiz de exemplo criado na primeira subida, para testar a apresentação de cara. */
const SAMPLE: QuizInput = {
  title: 'Quiz de aquecimento',
  questions: [
    q('Qual é a capital de Goiás?', ['Anápolis', 'Goiânia', 'Brasília', 'Aparecida de Goiânia'], 1),
    q('Quantos metros quadrados tem um terreno de 12 m × 30 m?', ['300 m²', '420 m²', '360 m²', '240 m²'], 2),
    q('Qual documento comprova quem é o dono de um imóvel?', ['Matrícula atualizada', 'Conta de luz', 'Contrato de gaveta', 'Planta baixa'], 0),
    q('O ITBI é um imposto…', ['Federal', 'Estadual', 'Municipal', ''], 2, 10),
    q('Em uma planta, o que costuma indicar a sigla “A.S.”?', ['Área de serviço', 'Ar suspenso', 'Acesso social', 'Área sombreada'], 0),
  ],
};

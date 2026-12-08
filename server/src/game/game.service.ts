import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { DbService } from '../db.service.js';
import type { Quiz } from '../quizzes/quiz.types.js';
import { GRACE_MS, Game, type GameSnapshot } from './game.js';

/** Partida parada há mais tempo que isso é descartada. */
const IDLE_TTL_MS = 4 * 60 * 60 * 1000;
const FINISHED_TTL_MS = 60 * 60 * 1000;
const ANSWER_PERSIST_DELAY_MS = 800;

/**
 * Guarda as partidas em memória e espelha cada uma no SQLite. Se o container
 * reiniciar no meio do jogo, as partidas voltam do banco e os timers são
 * reagendados pelos horários absolutos gravados.
 */
@Injectable()
export class GameService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('Game');
  private readonly games = new Map<string, Game>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly pendingPersist = new Map<string, NodeJS.Timeout>();
  /** Versão (updated_at) que esta instância gravou ou leu por último, por partida. */
  private readonly versions = new Map<string, number>();
  private sweeper?: NodeJS.Timeout;
  private listener: (g: Game) => void = () => {};

  constructor(private readonly dbs: DbService) {}

  onModuleInit() {
    const now = Date.now();
    const rows = this.dbs.db.prepare('SELECT code, data, updated_at FROM games').all() as {
      code: string;
      data: string;
      updated_at: number;
    }[];
    for (const row of rows) {
      try {
        const game = Game.restore(JSON.parse(row.data) as GameSnapshot);
        if (this.expired(game, now)) {
          this.forget(game.code);
          continue;
        }
        this.games.set(game.code, game);
        this.versions.set(game.code, row.updated_at);
        this.schedule(game);
      } catch (err) {
        this.log.error(`Snapshot inválido da partida ${row.code}: ${String(err)}`);
        this.forget(row.code);
      }
    }
    if (this.games.size) this.log.log(`${this.games.size} partida(s) restaurada(s) do banco`);
    this.sweeper = setInterval(() => this.sweep(), 5 * 60 * 1000);
    this.sweeper.unref();
  }

  onModuleDestroy() {
    clearInterval(this.sweeper);
    for (const t of this.timers.values()) clearTimeout(t);
    for (const [code, t] of this.pendingPersist) {
      clearTimeout(t);
      const g = this.games.get(code);
      if (g) this.persist(g);
    }
  }

  /** O gateway se registra aqui para transmitir o estado a cada mudança. */
  onChange(fn: (g: Game) => void) {
    this.listener = fn;
  }

  /**
   * Busca a partida conferindo o banco: num deploy com rolling update do Coolify,
   * o container antigo e o novo dividem o mesmo arquivo por alguns segundos, e a
   * versão mais nova gravada por qualquer um deles é a que vale.
   */
  get(rawCode: unknown): Game | undefined {
    const code = typeof rawCode === 'string' ? rawCode.trim() : '';
    if (!/^\d{6}$/.test(code)) return undefined;
    const current = this.games.get(code);
    const row = this.dbs.db.prepare('SELECT updated_at FROM games WHERE code = ?').get(code) as
      | { updated_at: number }
      | undefined;
    if (!row) {
      if (current) this.drop(current.code); // encerrada pela outra instância
      return undefined;
    }
    if (current && row.updated_at <= (this.versions.get(current.code) ?? 0)) return current;
    return this.reload(code, current);
  }

  private reload(code: string, previous: Game | undefined): Game | undefined {
    const row = this.dbs.db.prepare('SELECT data, updated_at FROM games WHERE code = ?').get(code) as
      | { data: string; updated_at: number }
      | undefined;
    if (!row) return undefined;
    const game = Game.restore(JSON.parse(row.data) as GameSnapshot);
    // Quem está conectado a esta instância continua conectado.
    for (const p of game.players.values()) p.connected = previous?.players.get(p.id)?.connected ?? false;
    this.games.set(code, game);
    this.versions.set(code, row.updated_at);
    this.schedule(game);
    return game;
  }

  /** Partidas aguardando jogadores: a tela inicial entra direto se houver só uma. */
  openLobbies() {
    const codes = this.dbs.db.prepare('SELECT code FROM games').all() as { code: string }[];
    return codes
      .map((r) => this.get(r.code))
      .filter((g): g is Game => g?.phase === 'lobby')
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((g) => ({ code: g.code, title: g.quiz.title, playerCount: g.players.size }));
  }

  create(quiz: Quiz): Game {
    let code: string;
    do code = String(randomInt(100000, 1000000));
    while (this.games.has(code));
    const game = new Game(code, structuredClone(quiz), Date.now());
    this.games.set(code, game);
    this.changed(game);
    this.log.log(`Partida ${code} criada: “${quiz.title}”`);
    return game;
  }

  end(game: Game) {
    this.drop(game.code);
    this.forget(game.code);
  }

  private drop(code: string) {
    clearTimeout(this.timers.get(code));
    clearTimeout(this.pendingPersist.get(code));
    this.timers.delete(code);
    this.pendingPersist.delete(code);
    this.games.delete(code);
    this.versions.delete(code);
  }

  /** Grava, reagenda os timers e avisa o gateway. Chamar após qualquer mudança de fase. */
  changed(game: Game) {
    clearTimeout(this.pendingPersist.get(game.code));
    this.pendingPersist.delete(game.code);
    this.persist(game);
    this.schedule(game);
    this.listener(game);
  }

  /** Respostas chegam em rajada: grava uma vez só, logo depois. */
  persistSoon(game: Game) {
    if (this.pendingPersist.has(game.code)) return;
    const t = setTimeout(() => {
      this.pendingPersist.delete(game.code);
      if (this.games.get(game.code) === game) this.persist(game);
    }, ANSWER_PERSIST_DELAY_MS);
    this.pendingPersist.set(game.code, t);
  }

  private schedule(game: Game) {
    clearTimeout(this.timers.get(game.code));
    this.timers.delete(game.code);
    if (game.phaseEndsAt === null) return;
    const extra = game.phase === 'question' ? GRACE_MS : 0;
    const delay = Math.max(0, game.phaseEndsAt + extra - Date.now());
    const timer = setTimeout(() => {
      this.timers.delete(game.code);
      if (this.games.get(game.code) !== game) return;
      // Outra instância pode ter avançado a partida; age sobre a versão mais nova.
      const fresh = this.get(game.code);
      if (fresh !== game) return;
      const now = Date.now();
      const moved = game.phase === 'intro' ? game.openQuestion(now) : game.phase === 'question' && game.closeQuestion(now);
      if (moved) this.changed(game);
    }, delay);
    this.timers.set(game.code, timer);
  }

  private persist(game: Game) {
    const version = Math.max(Date.now(), (this.versions.get(game.code) ?? 0) + 1);
    this.dbs.db
      .prepare(
        'INSERT INTO games (code, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(code) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at',
      )
      .run(game.code, JSON.stringify(game.snapshot()), version);
    this.versions.set(game.code, version);
  }

  private forget(code: string) {
    this.dbs.db.prepare('DELETE FROM games WHERE code = ?').run(code);
  }

  private expired(game: Game, now: number) {
    const ttl = game.phase === 'podium' ? FINISHED_TTL_MS : IDLE_TTL_MS;
    return now - game.lastActivity > ttl;
  }

  private sweep() {
    const now = Date.now();
    for (const game of this.games.values()) {
      if (this.expired(game, now)) {
        this.log.log(`Partida ${game.code} encerrada por inatividade`);
        this.end(game);
      }
    }
  }
}

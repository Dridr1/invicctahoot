import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Server, Socket } from 'socket.io';
import { pinMatches } from '../config.js';
import { QuizzesService } from '../quizzes/quizzes.service.js';
import type { Game, JoinError } from './game.js';
import { GameService } from './game.service.js';

interface SocketData {
  code?: string;
  role?: 'host' | 'player';
  playerId?: string;
}

type Ack = { ok: true; [k: string]: unknown } | { ok: false; error: string };

const JOIN_ERRORS: Record<JoinError, string> = {
  'name-empty': 'Digite seu nome para entrar.',
  'name-taken': 'Já tem alguém com esse nome. Tente outro.',
  'game-over': 'Essa partida já terminou.',
  'game-full': 'A partida está lotada.',
};

const hostRoom = (code: string) => `h:${code}`;
const playerRoom = (code: string, id: string) => `p:${code}:${id}`;
const fail = (error: string): Ack => ({ ok: false, error });

@Controller('api/games')
export class GamesController {
  constructor(private readonly games: GameService) {}

  @Get('open')
  open() {
    return this.games.openLobbies();
  }

  @Get(':code')
  one(@Param('code') code: string) {
    const g = this.games.get(code);
    if (!g || g.phase === 'podium') throw new NotFoundException('Partida não encontrada.');
    return { code: g.code, title: g.quiz.title, phase: g.phase };
  }
}

@WebSocketGateway({ path: '/socket.io', pingInterval: 10000, pingTimeout: 8000 })
export class GameGateway implements OnGatewayInit, OnGatewayDisconnect {
  @WebSocketServer() io!: Server;

  constructor(
    private readonly games: GameService,
    private readonly quizzes: QuizzesService,
  ) {}

  afterInit() {
    this.games.onChange((g) => this.broadcast(g));
  }

  private broadcast(g: Game) {
    const now = Date.now();
    this.io.to(hostRoom(g.code)).emit('state', g.hostView(now));
    for (const p of g.players.values()) this.sendPlayer(g, p.id, now);
  }

  private sendHost(g: Game) {
    this.io.to(hostRoom(g.code)).emit('state', g.hostView(Date.now()));
  }

  private sendPlayer(g: Game, playerId: string, now = Date.now()) {
    this.io.to(playerRoom(g.code, playerId)).emit('state', g.playerView(playerId, now));
  }

  private data(s: Socket) {
    return s.data as SocketData;
  }

  /** Jogo do apresentador conectado neste socket. */
  private hostGame(s: Socket): Game | undefined {
    const d = this.data(s);
    return d.role === 'host' ? this.games.get(d.code) : undefined;
  }

  private attachHost(s: Socket, g: Game) {
    Object.assign(this.data(s), { code: g.code, role: 'host', playerId: undefined });
    void s.join(hostRoom(g.code));
    s.emit('state', g.hostView(Date.now()));
  }

  private attachPlayer(s: Socket, g: Game, playerId: string) {
    Object.assign(this.data(s), { code: g.code, role: 'player', playerId });
    void s.join(playerRoom(g.code, playerId));
  }

  // ——— Apresentador ———

  @SubscribeMessage('host:create')
  hostCreate(@ConnectedSocket() s: Socket, @MessageBody() body: { quizId?: string; pin?: string }): Ack {
    if (!pinMatches(body?.pin)) return fail('PIN incorreto.');
    const quiz = this.quizzes.get(String(body?.quizId ?? ''));
    if (!quiz) return fail('Quiz não encontrado.');
    if (quiz.questions.length === 0) return fail('Esse quiz não tem perguntas.');
    const g = this.games.create(quiz);
    this.attachHost(s, g);
    return { ok: true, code: g.code, hostToken: g.hostToken };
  }

  @SubscribeMessage('host:resume')
  hostResume(@ConnectedSocket() s: Socket, @MessageBody() body: { code?: string; hostToken?: string }): Ack {
    const g = this.games.get(body?.code);
    if (!g || g.hostToken !== body?.hostToken) return fail('Partida não encontrada.');
    this.attachHost(s, g);
    return { ok: true };
  }

  @SubscribeMessage('host:start')
  hostStart(@ConnectedSocket() s: Socket): Ack {
    const g = this.hostGame(s);
    if (!g) return fail('Partida não encontrada.');
    if (g.players.size === 0) return fail('Espere pelo menos uma pessoa entrar.');
    if (g.start(Date.now())) this.games.changed(g);
    return { ok: true };
  }

  @SubscribeMessage('host:next')
  hostNext(@ConnectedSocket() s: Socket): Ack {
    const g = this.hostGame(s);
    if (!g) return fail('Partida não encontrada.');
    if (g.next(Date.now())) this.games.changed(g);
    return { ok: true };
  }

  /** Encerra o tempo da pergunta agora (ou pula a contagem da introdução). */
  @SubscribeMessage('host:skip')
  hostSkip(@ConnectedSocket() s: Socket): Ack {
    const g = this.hostGame(s);
    if (!g) return fail('Partida não encontrada.');
    const now = Date.now();
    if (g.phase === 'intro' ? g.openQuestion(now) : g.closeQuestion(now)) this.games.changed(g);
    return { ok: true };
  }

  @SubscribeMessage('host:kick')
  hostKick(@ConnectedSocket() s: Socket, @MessageBody() body: { playerId?: string }): Ack {
    const g = this.hostGame(s);
    const id = String(body?.playerId ?? '');
    if (!g || !g.players.has(id)) return fail('Jogador não encontrado.');
    this.io.to(playerRoom(g.code, id)).emit('kicked');
    this.io.in(playerRoom(g.code, id)).socketsLeave(playerRoom(g.code, id));
    g.kick(id);
    this.games.changed(g);
    return { ok: true };
  }

  @SubscribeMessage('host:end')
  hostEnd(@ConnectedSocket() s: Socket): Ack {
    const g = this.hostGame(s);
    if (!g) return fail('Partida não encontrada.');
    this.io.to(`h:${g.code}`).emit('ended');
    for (const p of g.players.values()) this.io.to(playerRoom(g.code, p.id)).emit('ended');
    this.games.end(g);
    return { ok: true };
  }

  // ——— Participante ———

  @SubscribeMessage('player:join')
  playerJoin(@ConnectedSocket() s: Socket, @MessageBody() body: { code?: string; name?: string }): Ack {
    const g = this.games.get(body?.code);
    if (!g) return fail('Partida não encontrada. Confira o código.');
    const result = g.join(body?.name, Date.now());
    if (typeof result === 'string') return fail(JOIN_ERRORS[result]);
    this.attachPlayer(s, g, result.id);
    this.games.changed(g);
    return { ok: true, code: g.code, token: result.token };
  }

  @SubscribeMessage('player:resume')
  playerResume(@ConnectedSocket() s: Socket, @MessageBody() body: { code?: string; token?: string }): Ack {
    const g = this.games.get(body?.code);
    const p = g?.findByToken(body?.token);
    if (!g || !p) return fail('Sua partida não está mais disponível.');
    this.attachPlayer(s, g, p.id);
    if (!p.connected) {
      p.connected = true;
      this.sendHost(g);
    }
    this.sendPlayer(g, p.id);
    return { ok: true };
  }

  @SubscribeMessage('player:answer')
  playerAnswer(@ConnectedSocket() s: Socket, @MessageBody() body: { choice?: number }): Ack {
    const { code, role, playerId } = this.data(s);
    const g = this.games.get(code);
    if (!g || role !== 'player' || !playerId) return fail('Partida não encontrada.');
    const now = Date.now();
    const outcome = g.answer(playerId, body?.choice, now);
    if (outcome !== 'ok') return fail(outcome === 'closed' ? 'O tempo acabou.' : 'Resposta não registrada.');
    if (g.allAnswered() && g.closeQuestion(now)) {
      this.games.changed(g);
    } else {
      this.games.persistSoon(g);
      this.sendPlayer(g, playerId, now);
      this.sendHost(g);
    }
    return { ok: true };
  }

  @SubscribeMessage('player:leave')
  playerLeave(@ConnectedSocket() s: Socket): Ack {
    const { code, role, playerId } = this.data(s);
    const g = this.games.get(code);
    if (g && role === 'player' && playerId && g.phase === 'lobby') {
      void s.leave(playerRoom(g.code, playerId));
      g.kick(playerId);
      this.games.changed(g);
    }
    this.data(s).code = undefined;
    return { ok: true };
  }

  handleDisconnect(s: Socket) {
    const { code, role, playerId } = this.data(s);
    const g = this.games.get(code);
    if (!g || role !== 'player' || !playerId) return;
    const p = g.players.get(playerId);
    // Ainda há outra aba do mesmo jogador aberta?
    if (!p || (this.io.sockets.adapter.rooms.get(playerRoom(g.code, playerId))?.size ?? 0) > 0) return;
    p.connected = false;
    // Se só faltava quem caiu, não faz sentido esperar o relógio.
    if (g.phase === 'question' && g.answeredCount > 0 && g.allAnswered() && g.closeQuestion(Date.now())) {
      this.games.changed(g);
    } else {
      this.sendHost(g);
    }
  }
}

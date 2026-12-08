// Partida completa contra o servidor real (dist/), com reinício no meio do jogo.
// Rode depois de buildar servidor e cliente: npm run build && npm run test:e2e
import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const { io } = require('socket.io-client');

const ROOT = fileURLToPath(new URL('../..', import.meta.url)).replace(/\/$/, '');
const PORT = 3100;
const BASE = `http://localhost:${PORT}`;
const DATA = mkdtempSync(join(tmpdir(), 'hoot-e2e-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
let failures = 0;
const ok = (cond, msg) => {
  console.log(`${cond ? 'ok  ' : 'FAIL'} ${msg}`);
  if (!cond) failures++;
};

async function startServer() {
  server = spawn('node', ['dist/main.js'], {
    cwd: `${ROOT}/server`,
    env: { ...process.env, PORT, DATA_DIR: DATA, HOOT_PIN: '1234', CLIENT_DIR: `${ROOT}/client/dist` },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stderr.on('data', (d) => process.stderr.write(d));
  for (let i = 0; i < 50; i++) {
    try {
      if ((await fetch(`${BASE}/healthz`)).ok) return;
    } catch {}
    await sleep(100);
  }
  throw new Error('servidor não subiu');
}
async function stopServer() {
  const done = new Promise((r) => server.once('exit', r));
  server.kill('SIGTERM');
  await done;
}

/** Cliente que guarda o último estado e se reidentifica a cada conexão. */
function client(resume) {
  const s = io(BASE, { transports: ['websocket'], reconnectionDelay: 200, reconnectionDelayMax: 400 });
  const c = { s, state: null, resume };
  s.on('state', (st) => (c.state = st));
  s.on('connect', () => c.resume && s.emit(...c.resume(), () => {}));
  c.emit = (ev, payload) => new Promise((r) => s.emit(ev, payload ?? {}, r));
  c.until = async (pred, label, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (c.state && pred(c.state)) return c.state;
      await sleep(25);
    }
    throw new Error(`timeout esperando ${label}; estado: ${JSON.stringify(c.state)?.slice(0, 300)}`);
  };
  c.connected = () => new Promise((r) => (s.connected ? r() : s.once('connect', r)));
  return c;
}

try {
  await startServer();
  const pinH = { 'x-hoot-pin': '1234' };
  ok((await fetch(`${BASE}/api/quizzes`)).status === 401, 'API de quizzes exige PIN');
  const quizzes = await (await fetch(`${BASE}/api/quizzes`, { headers: pinH })).json();
  ok(quizzes.length === 1 && quizzes[0].questionCount === 5, 'quiz de exemplo criado no primeiro boot');
  const bad = await fetch(`${BASE}/api/quizzes`, { method: 'POST', headers: { ...pinH, 'content-type': 'application/json' }, body: JSON.stringify({ title: '', questions: [] }) });
  ok(bad.status === 400 && (await bad.json()).message.length === 2, 'quiz inválido volta 400 com as mensagens');
  const html = await fetch(`${BASE}/jogar`);
  ok(html.ok && (await html.text()).includes('<div id="root">'), 'rotas do React caem no index.html');
  ok((await fetch(`${BASE}/api/nada`)).status === 404, '/api desconhecida continua 404');

  const host = client();
  await host.connected();
  ok(!(await host.emit('host:create', { quizId: quizzes[0].id, pin: '0000' })).ok, 'apresentar com PIN errado é recusado');
  const created = await host.emit('host:create', { quizId: quizzes[0].id, pin: '1234' });
  ok(created.ok && /^\d{6}$/.test(created.code), `partida criada: ${created.code}`);
  const { code, hostToken } = created;
  host.resume = () => ['host:resume', { code, hostToken }];

  const open = await (await fetch(`${BASE}/api/games/open`)).json();
  ok(open.length === 1 && open[0].code === code, 'tela inicial acha a única partida aberta');

  const players = [];
  for (const name of ['Ana', 'Bruno', 'Carla']) {
    const p = client();
    await p.connected();
    const r = await p.emit('player:join', { code, name });
    ok(r.ok, `${name} entrou só com o nome`);
    p.resume = () => ['player:resume', { code, token: r.token }];
    players.push(p);
  }
  const dup = client();
  await dup.connected();
  ok(!(await dup.emit('player:join', { code, name: ' ana ' })).ok, 'nome repetido é recusado');
  dup.s.close();
  await host.until((s) => s.players?.length === 3, 'lobby com 3');

  ok((await host.emit('host:start')).ok, 'apresentador começou');
  await host.until((s) => s.phase === 'intro', 'intro');
  const q0 = await players[0].until((s) => s.phase === 'question', 'pergunta 1 aberta', 6000);
  ok(q0.question.correct === null, 'celular não recebe a resposta certa durante a pergunta');
  const correct = 1; // Goiânia
  await players[0].emit('player:answer', { choice: correct });
  await sleep(1500);
  await players[1].emit('player:answer', { choice: 0 });
  await sleep(1000);
  ok(!(await players[0].emit('player:answer', { choice: 0 })).ok, 'segunda resposta da mesma pessoa é recusada');
  await host.until((s) => s.answeredCount === 2, 'contador de respostas no telão');

  // —— Reinício do servidor com a pergunta aberta ——
  await sleep(900); // deixa a gravação adiada das respostas acontecer
  await stopServer();
  await startServer();
  await Promise.all([host, ...players].map((c) => c.until(() => c.s.connected, 'reconexão', 10000)));
  await sleep(500);
  ok(host.state.phase === 'question' && host.state.answeredCount === 2, 'após o reinício a pergunta continua aberta com as 2 respostas');
  await players[2].emit('player:answer', { choice: correct });
  const rev = await host.until((s) => s.phase === 'reveal', 'revelação automática quando todos responderam');
  ok(JSON.stringify(rev.distribution) === '[1,2,0,0]', `distribuição ${JSON.stringify(rev.distribution)}`);
  const [a, b, c] = players.map((p) => p.state);
  await players[2].until((s) => s.phase === 'reveal', 'carla na revelação');
  ok(players[0].state.result.correct && players[0].state.result.points > 900, `Ana (rápida) fez ${players[0].state.result.points}`);
  ok(players[1].state.result.correct === false && players[1].state.me.score === 0, 'Bruno errou e ficou com 0');
  ok(players[2].state.result.points < players[0].state.result.points, `Carla (mais lenta) fez ${players[2].state.result.points}`);
  ok(players[0].state.me.rank === 1 && players[2].state.behind?.name === 'Ana', 'ranking e “atrás de Ana”');
  void a, b, c;

  await host.emit('host:next');
  const lb = await host.until((s) => s.phase === 'leaderboard', 'placar');
  ok(lb.leaderboard[0].name === 'Ana' && lb.leaderboard.length === 3, 'placar com Ana em 1º');

  // Perguntas 2 a 5: o apresentador encerra o tempo na mão; Carla acerta sempre.
  for (let i = 1; i < 5; i++) {
    await host.emit('host:next');
    await host.until((s) => s.phase === 'intro' && s.questionIndex === i, `intro ${i + 1}`);
    await host.emit('host:skip'); // pula a contagem
    await players[2].until((s) => s.phase === 'question' && s.questionIndex === i, `pergunta ${i + 1}`);
    const answers = [1, 2, 0, 2, 0];
    await players[2].emit('player:answer', { choice: answers[i] });
    await host.emit('host:skip');
    await host.until((s) => s.phase === 'reveal', `revelação ${i + 1}`);
    await host.emit('host:next');
  }
  const pod = await host.until((s) => s.phase === 'podium', 'pódio');
  ok(pod.leaderboard[0].name === 'Carla' && pod.leaderboard[0].streak === 5, `pódio: Carla em 1º com 5 seguidas (${pod.leaderboard[0].score} pts)`);
  const carla = await players[2].until((s) => s.phase === 'podium', 'pódio no celular');
  ok(carla.me.rank === 1, 'celular mostra 1º lugar');

  await host.emit('host:end');
  await sleep(200);
  ok((await (await fetch(`${BASE}/api/games/open`)).json()).length === 0, 'partida encerrada sai da lista');
  [host, ...players].forEach((x) => x.s.close());
} catch (err) {
  failures++;
  console.error('ERRO', err);
} finally {
  if (server) await stopServer();
  console.log(failures ? `\n${failures} falha(s)` : '\ntudo certo');
  process.exit(failures ? 1 : 0);
}

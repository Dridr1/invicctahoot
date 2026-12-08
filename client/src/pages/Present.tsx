import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { CountUp, Logo, Offline, fmt, useRemaining } from '../components/common';
import { Shape } from '../components/Shape';
import { hostTokens } from '../lib/api';
import { emit, useGameState } from '../lib/socket';
import type { HostState, LeaderRow } from '../lib/types';

type HS = HostState & { receivedAt: number };

export default function Present() {
  const { code = '' } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const [confirmEnd, setConfirmEnd] = useState(false);

  const lost = useCallback(
    (msg: string) => {
      hostTokens.clear(code);
      navigate('/admin', { replace: true, state: { notice: msg } });
    },
    [code, navigate],
  );
  const resume = useCallback(() => emit('host:resume', { code, hostToken: hostTokens.get(code) }), [code]);
  const { state, online } = useGameState<HostState>(resume, lost);

  const act = useCallback(async (event: string, payload?: unknown) => {
    const r = await emit(event, payload);
    setError(r.ok ? null : r.error);
    return r.ok;
  }, []);

  const primary = state ? primaryAction(state) : null;

  // Espaço, Enter ou → avançam; F alterna a tela cheia.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.repeat) return;
      if ((e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') && primary) {
        e.preventDefault();
        void act(primary.event);
      }
      if (e.key === 'f' || e.key === 'F') toggleFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [primary, act]);

  useEffect(() => {
    if (!confirmEnd) return;
    const t = setTimeout(() => setConfirmEnd(false), 4000);
    return () => clearTimeout(t);
  }, [confirmEnd]);

  async function end() {
    // Fora do pódio, encerrar pede um segundo clique: a partida e o placar somem.
    if (state?.phase !== 'podium' && !confirmEnd) return setConfirmEnd(true);
    await act('host:end');
    hostTokens.clear(code);
    navigate('/admin');
  }

  if (!state) {
    return (
      <main className="screen stage stage-wait">
        <Offline online={online} />
        <p className="rotulo">Conectando…</p>
      </main>
    );
  }

  return (
    <main className={`screen stage phase-${state.phase}`}>
      <Offline online={online} />
      <header className="stage-top">
        <Logo className="stage-logo" />
        <span className="rotulo stage-meta">
          {state.phase === 'lobby' || state.phase === 'podium'
            ? state.title
            : `Pergunta ${state.questionIndex + 1} de ${state.questionCount}`}
        </span>
        <span className="rotulo stage-meta num">{state.code}</span>
      </header>

      <div className="stage-body">
        {state.phase === 'lobby' && <Lobby state={state} onKick={(id) => void act('host:kick', { playerId: id })} />}
        {state.phase === 'intro' && <Intro state={state} />}
        {state.phase === 'question' && <QuestionStage state={state} />}
        {state.phase === 'reveal' && <Reveal state={state} />}
        {state.phase === 'leaderboard' && <Leaderboard rows={state.leaderboard ?? []} key={state.questionIndex} />}
        {state.phase === 'podium' && <Podium rows={state.leaderboard ?? []} />}
      </div>

      <footer className="stage-controls">
        <div className="stage-controls-left">
          <button className="btn btn-quiet" onClick={() => void end()}>
            {state.phase === 'podium' ? 'Fechar partida' : confirmEnd ? 'Clique de novo para encerrar' : 'Encerrar'}
          </button>
          <button className="btn btn-quiet" onClick={toggleFullscreen} title="Atalho: F">
            Tela cheia
          </button>
        </div>
        {error && <p className="stage-error">{error}</p>}
        {primary && (
          <button
            className="btn btn-primary btn-stage"
            onClick={() => void act(primary.event)}
            disabled={state.phase === 'lobby' && state.playerCount === 0}
          >
            {primary.label}
          </button>
        )}
      </footer>
    </main>
  );
}

function primaryAction(s: HostState): { event: string; label: string } | null {
  switch (s.phase) {
    case 'lobby':
      return { event: 'host:start', label: 'Começar' };
    case 'intro':
      return { event: 'host:skip', label: 'Mostrar alternativas' };
    case 'question':
      return { event: 'host:skip', label: 'Encerrar tempo' };
    case 'reveal':
      return { event: 'host:next', label: s.isLast ? 'Ver pódio' : 'Placar' };
    case 'leaderboard':
      return { event: 'host:next', label: 'Próxima pergunta' };
    default:
      return null;
  }
}

function toggleFullscreen() {
  if (document.fullscreenElement) void document.exitFullscreen();
  else void document.documentElement.requestFullscreen?.();
}

function Lobby({ state, onKick }: { state: HS; onKick: (id: string) => void }) {
  const joinUrl = `${window.location.origin}/j/${state.code}`;
  const players = state.players ?? [];
  return (
    <section className="lobby">
      <div className="lobby-join">
        <p className="rotulo">Para jogar, acesse</p>
        <p className="lobby-url">{window.location.host}</p>
        <p className="lobby-hint">e digite só o seu nome. Ou aponte a câmera para o código ao lado.</p>
        <p className="rotulo lobby-code-label">Código da partida</p>
        <p className="lobby-code num">
          {state.code.slice(0, 3)}&thinsp;{state.code.slice(3)}
        </p>
      </div>
      <div className="lobby-qr">
        <QRCodeSVG value={joinUrl} size={320} bgColor="#F5F0E6" fgColor="#142638" level="M" marginSize={2} />
      </div>
      <div className="lobby-players">
        <p className="lobby-count">
          <span className="num">{players.length}</span> {players.length === 1 ? 'jogador' : 'jogadores'}
        </p>
        {players.length === 0 ? (
          <p className="lobby-empty">Esperando a primeira pessoa entrar…</p>
        ) : (
          <ul className="chips">
            {players.map((p) => (
              <li key={p.id} className={`chip pop ${p.connected ? '' : 'chip-off'}`}>
                <button onClick={() => onKick(p.id)} title={`Remover ${p.name}`}>
                  {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function Intro({ state }: { state: HS }) {
  const remaining = useRemaining(state) ?? 0;
  const q = state.question!;
  return (
    <section className="intro" key={state.questionIndex}>
      <h1 className="intro-text rise">{q.text}</h1>
      {q.points !== 'standard' && (
        <p className="badge badge-stage">{q.points === 'double' ? 'Pontos em dobro' : 'Esta pergunta não vale pontos'}</p>
      )}
      <div className="intro-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(1, remaining / 4000)})` }} />
      </div>
    </section>
  );
}

function Timer({ state }: { state: HS }) {
  const remaining = useRemaining(state) ?? 0;
  const total = (state.question?.timeLimit ?? 1) * 1000;
  const k = Math.max(0, Math.min(1, remaining / total));
  const C = 2 * Math.PI * 54;
  const secs = Math.ceil(remaining / 1000);
  return (
    <div className={`timer ${secs <= 5 ? 'timer-late' : ''}`} role="timer" aria-label={`${secs} segundos`}>
      <svg viewBox="0 0 120 120" aria-hidden="true">
        <circle cx="60" cy="60" r="54" className="timer-track" />
        <circle cx="60" cy="60" r="54" className="timer-arc" strokeDasharray={C} strokeDashoffset={C * (1 - k)} />
      </svg>
      <span className="timer-num num">{secs}</span>
    </div>
  );
}

function QuestionStage({ state }: { state: HS }) {
  const q = state.question!;
  return (
    <section className="qstage">
      <h1 className="qstage-text">{q.text}</h1>
      <div className="qstage-mid">
        <Timer state={state} />
        <div className="answered">
          <span className="answered-num num">{state.answeredCount}</span>
          <span className="rotulo">de {state.playerCount} responderam</span>
        </div>
      </div>
      <Tiles q={q} />
    </section>
  );
}

function Tiles({ q, correct = null }: { q: NonNullable<HostState['question']>; correct?: number | null }) {
  return (
    <div className={`stage-tiles n${q.options.length}`}>
      {q.options.map((o) => (
        <div
          key={o.index}
          className={`tile tile-${o.index} ${correct === null ? '' : o.index === correct ? 'tile-right' : 'tile-dim'}`}
        >
          <Shape index={o.index} size={44} />
          <span className="tile-text">{o.text}</span>
          {correct === o.index && <span className="tile-check">✓</span>}
        </div>
      ))}
    </div>
  );
}

function Reveal({ state }: { state: HS }) {
  const q = state.question!;
  const dist = state.distribution ?? [0, 0, 0, 0];
  const max = Math.max(1, ...dist);
  return (
    <section className="qstage">
      <h1 className="qstage-text">{q.text}</h1>
      <div className="dist" aria-label="Respostas por alternativa">
        {q.options.map((o, i) => (
          <div key={o.index} className={`dist-col ${o.index === q.correct ? 'dist-right' : 'dist-wrong'}`}>
            <span className="dist-n num">{dist[o.index]}</span>
            <span
              className={`dist-bar tile-${o.index}`}
              style={{ height: `${(dist[o.index] / max) * 100}%`, animationDelay: `${i * 90}ms` }}
            />
            <span className={`dist-shape tile-${o.index}`}>
              <Shape index={o.index} size={28} />
              {o.index === q.correct && <span className="dist-check">✓</span>}
            </span>
          </div>
        ))}
      </div>
      <Tiles q={q} correct={q.correct} />
    </section>
  );
}

const ROW_H = 92;

/** Placar: cada linha parte da colocação anterior e desliza para a nova. */
function Leaderboard({ rows }: { rows: LeaderRow[] }) {
  const [settled, setSettled] = useState(false);
  useLayoutEffect(() => {
    const id = requestAnimationFrame(() => requestAnimationFrame(() => setSettled(true)));
    return () => cancelAnimationFrame(id);
  }, []);
  const slot = (r: LeaderRow) => (settled ? r.rank : Math.min(r.prevRank ?? rows.length + 1, rows.length + 1)) - 1;
  return (
    <section className="board">
      <h1 className="board-title">Placar</h1>
      <ol className="board-list" style={{ height: rows.length * ROW_H }}>
        {rows.map((r) => (
          <li
            key={r.id}
            className={`board-row ${r.rank === 1 ? 'board-first' : ''}`}
            style={{ transform: `translateY(${slot(r) * ROW_H}px)` }}
          >
            <span className="board-rank num">{r.rank}</span>
            <span className="board-name">{r.name}</span>
            {r.streak >= 2 && <span className="board-streak">{r.streak} seguidas</span>}
            {r.gained > 0 && <span className="board-gain num">+{fmt(r.gained)}</span>}
            <span className="board-score">
              <CountUp from={r.score - r.gained} value={r.score} duration={1200} />
            </span>
          </li>
        ))}
      </ol>
      {rows.length === 0 && <p className="lobby-empty">Ninguém pontuou ainda.</p>}
    </section>
  );
}

function Podium({ rows }: { rows: LeaderRow[] }) {
  const [first, second, third] = rows;
  const rest = rows.slice(3);
  return (
    <section className="podium">
      <div className="podium-stands">
        {[second, first, third].map((r, i) =>
          r ? (
            <div key={r.id} className={`stand stand-${r.rank}`} style={{ animationDelay: `${[1200, 2400, 300][i]}ms` }}>
              <span className="stand-name">{r.name}</span>
              <span className="stand-score num">{fmt(r.score)}</span>
              <div className="stand-block">
                {r.rank === 1 && <img src="/marca/inviccta-simbolo-marinho.svg" alt="" className="stand-symbol" />}
                <span className="stand-rank num">{r.rank}º</span>
              </div>
            </div>
          ) : (
            <div key={`empty-${i}`} className="stand stand-empty" />
          ),
        )}
      </div>
      {rest.length > 0 && (
        <ol className="podium-rest" start={4}>
          {rest.map((r) => (
            <li key={r.id}>
              <span className="num">{r.rank}º</span> {r.name} <span className="num">{fmt(r.score)}</span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

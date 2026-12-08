import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router';
import { CountUp, Offline, fmt, ordinal, useRemaining } from '../components/common';
import { Shape } from '../components/Shape';
import { playerSession } from '../lib/api';
import { emit, useGameState } from '../lib/socket';
import type { PlayerState } from '../lib/types';

export default function Play() {
  const navigate = useNavigate();
  const session = playerSession.get();

  const lost = useCallback(
    (notice: string) => {
      playerSession.clear();
      navigate('/', { replace: true, state: { notice } });
    },
    [navigate],
  );
  const resume = useCallback(
    () => (session ? emit('player:resume', session) : Promise.resolve({ ok: false as const, error: '' })),
    [session?.token],
  );
  const { state, online } = useGameState<PlayerState>(resume, lost);

  useEffect(() => {
    if (!session) navigate('/', { replace: true });
  }, [session, navigate]);

  if (!state) {
    return (
      <main className="screen play play-wait">
        <Offline online={online} />
        <p className="rotulo">Conectando…</p>
      </main>
    );
  }

  return (
    <main className={`screen play phase-${state.phase}`}>
      <Offline online={online} />
      <PhaseView state={state} onLeave={() => void emit('player:leave').then(() => lost(''))} />
      <footer className="play-bar">
        <span className="play-name">{state.me.name}</span>
        <span className="play-score">
          <CountUp value={state.me.score} /> pts
        </span>
      </footer>
    </main>
  );
}

function PhaseView({ state, onLeave }: { state: PlayerState & { receivedAt: number }; onLeave: () => void }) {
  switch (state.phase) {
    case 'lobby':
      return (
        <section className="play-center rise">
          <img className="play-symbol breathe" src="/marca/inviccta-simbolo-relevo-marfim.svg" alt="" />
          <p className="rotulo">Você está dentro</p>
          <h1 className="play-big">{state.me.name}</h1>
          <p className="play-sub">Olhe para o telão. O jogo começa em instantes.</p>
          <button className="btn btn-ghost" onClick={onLeave}>
            Trocar nome
          </button>
        </section>
      );
    case 'intro':
      return <Intro state={state} />;
    case 'question':
      return <Answer state={state} />;
    case 'reveal':
    case 'leaderboard':
      return <Result state={state} />;
    case 'podium':
      return <Final state={state} />;
  }
}

function Intro({ state }: { state: PlayerState & { receivedAt: number } }) {
  const remaining = useRemaining(state) ?? 0;
  return (
    <section className="play-center rise" key={state.questionIndex}>
      <p className="rotulo">
        Pergunta {state.questionIndex + 1} de {state.questionCount}
      </p>
      <h1 className="play-question">{state.question?.text}</h1>
      {state.question?.points === 'double' && <p className="badge">Pontos em dobro</p>}
      {state.question?.points === 'none' && <p className="badge">Vale zero pontos</p>}
      <div className="intro-bar" aria-hidden="true">
        <span style={{ transform: `scaleX(${Math.min(1, remaining / 4000)})` }} />
      </div>
    </section>
  );
}

function Answer({ state }: { state: PlayerState & { receivedAt: number } }) {
  const remaining = useRemaining(state) ?? 0;
  const [pending, setPending] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const q = state.question!;
  const chosen = state.answered ?? pending;

  async function choose(index: number) {
    if (chosen !== null) return;
    setPending(index);
    navigator.vibrate?.(30);
    const r = await emit('player:answer', { choice: index });
    if (!r.ok) {
      setPending(null);
      setError(r.error);
    }
  }

  if (chosen !== null) {
    return (
      <section className="play-center rise">
        <span className={`chosen tile-${chosen}`}>
          <Shape index={chosen} size={56} />
        </span>
        <p className="rotulo">Resposta registrada</p>
        <h1 className="play-big">{q.options.find((o) => o.index === chosen)?.text}</h1>
        <p className="play-sub">Aguarde o tempo acabar.</p>
      </section>
    );
  }

  return (
    <section className="answer">
      <header className="answer-head">
        <p className="answer-q">{q.text}</p>
        <span className="answer-time num" aria-label="segundos restantes">
          {Math.ceil(remaining / 1000)}
        </span>
      </header>
      {error && <p className="form-error">{error}</p>}
      <div className={`answer-grid n${q.options.length}`}>
        {q.options.map((o) => (
          <button key={o.index} className={`tile tile-${o.index}`} onClick={() => void choose(o.index)}>
            <Shape index={o.index} size={36} />
            <span className="tile-text">{o.text}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function Result({ state }: { state: PlayerState & { receivedAt: number } }) {
  const r = state.result;
  const kind = !r || !r.answered ? 'none' : r.correct ? 'right' : 'wrong';
  const gained = r ? r.points + r.bonus : 0;
  const correctText = state.question?.options.find((o) => o.index === state.question?.correct)?.text;
  return (
    <section className={`result result-${kind} rise`}>
      <div className="result-mark" aria-hidden="true">
        {kind === 'right' ? '✓' : kind === 'wrong' ? '✕' : '–'}
      </div>
      <h1 className="result-title">
        {kind === 'right' ? 'Certa!' : kind === 'wrong' ? 'Não foi dessa vez' : 'Tempo esgotado'}
      </h1>
      {kind === 'right' ? (
        <p className="result-points num">+{fmt(gained)}</p>
      ) : (
        correctText && <p className="result-answer">A resposta era: {correctText}</p>
      )}
      {kind === 'right' && r && r.bonus > 0 && (
        <p className="result-streak">
          {state.me.streak} acertos seguidos · +{fmt(r.bonus)} de bônus
        </p>
      )}
      <p className="result-rank">
        Você está em <strong>{ordinal(state.me.rank)}</strong> lugar
        {state.behind && (
          <>
            <br />
            {fmt(state.behind.gap)} pts atrás de {state.behind.name}
          </>
        )}
      </p>
    </section>
  );
}

function Final({ state }: { state: PlayerState }) {
  const rank = state.me.rank;
  return (
    <section className="play-center rise">
      <p className="rotulo">Fim de jogo</p>
      <p className={`final-rank ${rank <= 3 ? 'final-top' : ''} num`}>{ordinal(rank)}</p>
      <h1 className="play-big">
        {rank === 1 ? 'Você venceu!' : rank <= 3 ? 'Você está no pódio!' : `de ${state.playerCount} jogadores`}
      </h1>
      <p className="play-sub">
        <span className="num">{fmt(state.me.score)}</span> pontos. Obrigado por jogar.
      </p>
    </section>
  );
}

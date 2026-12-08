import { useEffect, useRef, useState } from 'react';

/** Milissegundos restantes da fase, contados localmente a partir do último estado recebido. */
export function useRemaining(state: { remainingMs: number | null; receivedAt: number } | null) {
  const [now, setNow] = useState(() => performance.now());
  const active = state?.remainingMs != null;
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const tick = () => {
      setNow(performance.now());
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, state?.receivedAt]);
  if (!state || state.remainingMs == null) return null;
  return Math.max(0, state.remainingMs - (now - state.receivedAt));
}

/** Número que sobe suavemente até o valor final (placar). */
export function CountUp({ value, from, duration = 900 }: { value: number; from?: number; duration?: number }) {
  const [shown, setShown] = useState(from ?? value);
  const start = useRef(from ?? value);
  useEffect(() => {
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const a = start.current;
    if (reduce || a === value) {
      setShown(value);
      start.current = value;
      return;
    }
    const t0 = performance.now();
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - t0) / duration);
      const eased = 1 - Math.pow(1 - k, 3);
      setShown(Math.round(a + (value - a) * eased));
      if (k < 1) raf = requestAnimationFrame(step);
      else start.current = value;
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);
  return <span className="num">{shown.toLocaleString('pt-BR')}</span>;
}

export function Logo({ tone = 'marfim', className = '' }: { tone?: 'marfim' | 'marinho'; className?: string }) {
  return <img className={`logo ${className}`} src={`/marca/inviccta-integrada-relevo-${tone}.svg`} alt="Inviccta Imobiliária" />;
}

export function Offline({ online }: { online: boolean }) {
  if (online) return null;
  return (
    <div className="offline" role="status">
      Reconectando…
    </div>
  );
}

export const fmt = (n: number) => n.toLocaleString('pt-BR');

export function ordinal(n: number) {
  return `${n}º`;
}

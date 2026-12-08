import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type { Ack } from './types';

let shared: Socket | null = null;

export function getSocket(): Socket {
  shared ??= io({ path: '/socket.io', transports: ['websocket', 'polling'] });
  return shared;
}

export function emit<T extends Ack = Ack>(event: string, payload?: unknown): Promise<T> {
  return new Promise((resolve) => {
    getSocket()
      .timeout(8000)
      .emit(event, payload ?? {}, (err: Error | null, res: T) => {
        resolve(err ? ({ ok: false, error: 'Sem resposta do servidor. Confira sua conexão.' } as T) : res);
      });
  });
}

/**
 * Mantém o estado vindo do servidor e se reidentifica a cada (re)conexão,
 * por isso uma queda de Wi‑Fi ou um redeploy não tiram ninguém do jogo.
 */
export function useGameState<S>(resume: () => Promise<Ack>, onLost: (error: string) => void) {
  const [state, setState] = useState<S | null>(null);
  const [online, setOnline] = useState(true);
  const resumeRef = useRef(resume);
  const lostRef = useRef(onLost);
  resumeRef.current = resume;
  lostRef.current = onLost;

  useEffect(() => {
    const s = getSocket();
    const onState = (st: S) => setState({ ...st, receivedAt: performance.now() });
    const onConnect = async () => {
      setOnline(true);
      const r = await resumeRef.current();
      if (!r.ok) lostRef.current(r.error);
    };
    const onDisconnect = () => setOnline(false);
    const onEnded = () => lostRef.current('A partida foi encerrada.');
    const onKicked = () => lostRef.current('Você foi removido da partida.');
    s.on('state', onState);
    s.on('connect', onConnect);
    s.on('disconnect', onDisconnect);
    s.on('ended', onEnded);
    s.on('kicked', onKicked);
    if (s.connected) void onConnect();
    return () => {
      s.off('state', onState);
      s.off('connect', onConnect);
      s.off('disconnect', onDisconnect);
      s.off('ended', onEnded);
      s.off('kicked', onKicked);
    };
  }, []);

  return { state: state as (S & { receivedAt: number }) | null, online };
}

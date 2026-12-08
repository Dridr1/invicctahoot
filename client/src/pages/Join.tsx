import { useEffect, useState, type FormEvent } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import { Logo } from '../components/common';
import { api, playerSession } from '../lib/api';
import { emit } from '../lib/socket';

interface Lobby {
  code: string;
  title: string;
  playerCount: number;
}

const NAME_KEY = 'hoot:last-name';

/**
 * Entrada rápida: com uma partida aberta (ou chegando pelo QR code), basta o nome.
 * O código só é pedido quando há mais de uma partida, ou nenhuma, aberta.
 */
export default function Join() {
  const params = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const notice = (location.state as { notice?: string } | null)?.notice;

  const [lobbies, setLobbies] = useState<Lobby[] | null>(null);
  const [code, setCode] = useState(params.code ?? '');
  const [title, setTitle] = useState<string | null>(null);
  const [name, setName] = useState(() => localStorage.getItem(NAME_KEY) ?? '');
  const [error, setError] = useState<string | null>(notice ?? null);
  const [busy, setBusy] = useState(false);

  // Quem já está numa partida volta direto para ela.
  useEffect(() => {
    if (playerSession.get() && !notice) navigate('/jogar', { replace: true });
  }, [navigate, notice]);

  // Link do QR code: confere o código e mostra o nome do quiz.
  useEffect(() => {
    if (!params.code) return;
    api<{ title: string }>(`/api/games/${encodeURIComponent(params.code)}`)
      .then((g) => setTitle(g.title))
      .catch(() => {
        setCode('');
        setError('Esse código não está mais ativo. Confira no telão.');
      });
  }, [params.code]);

  // Sem código no link: procura partidas abertas, e continua procurando enquanto não houver.
  useEffect(() => {
    if (params.code) return;
    let alive = true;
    let timer: number | undefined;
    const load = async () => {
      try {
        const list = await api<Lobby[]>('/api/games/open');
        if (!alive) return;
        setLobbies(list);
        if (list.length === 1) {
          setCode(list[0].code);
          setTitle(list[0].title);
        }
        if (list.length === 0) timer = window.setTimeout(load, 3000);
      } catch {
        if (alive) timer = window.setTimeout(load, 3000);
      }
    };
    void load();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [params.code]);

  const needsCode = !params.code && lobbies !== null && lobbies.length !== 1 && !title;

  async function submit(e: FormEvent) {
    e.preventDefault();
    const clean = name.replace(/\s+/g, ' ').trim();
    if (!clean) return setError('Digite seu nome para entrar.');
    if (!code.trim()) return setError('Digite o código que aparece no telão.');
    setBusy(true);
    setError(null);
    const r = await emit<{ ok: true; code: string; token: string } | { ok: false; error: string }>('player:join', {
      code: code.trim(),
      name: clean,
    });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    localStorage.setItem(NAME_KEY, clean);
    playerSession.set({ code: r.code, token: r.token });
    navigate('/jogar', { replace: true });
  }

  function pick(l: Lobby) {
    setCode(l.code);
    setTitle(l.title);
    setError(null);
  }

  return (
    <main className="screen join">
      <header className="join-top">
        <Logo />
      </header>

      <form className="join-card" onSubmit={submit}>
        <p className="rotulo join-eyebrow">{title ? 'Você vai entrar em' : 'Quiz ao vivo'}</p>
        <h1 className="join-title">{title ?? 'Entre no jogo'}</h1>

        {needsCode && lobbies && lobbies.length > 1 && (
          <div className="join-lobbies">
            <p className="join-hint">Qual partida?</p>
            {lobbies.map((l) => (
              <button type="button" key={l.code} className="lobby-pick" onClick={() => pick(l)}>
                <span>{l.title}</span>
                <span className="num">{l.code}</span>
              </button>
            ))}
          </div>
        )}

        {needsCode && (
          <label className="field">
            <span className="field-label">Código do telão</span>
            <input
              inputMode="numeric"
              autoComplete="off"
              pattern="[0-9]*"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              placeholder="000000"
              className="input input-code num"
            />
          </label>
        )}
        {needsCode && lobbies?.length === 0 && (
          <p className="join-hint">Nenhuma partida aberta agora. Esta tela atualiza sozinha.</p>
        )}

        <label className="field">
          <span className="field-label">Seu nome</span>
          <input
            autoFocus={!needsCode}
            autoComplete="given-name"
            autoCapitalize="words"
            enterKeyHint="go"
            maxLength={20}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Como quer aparecer no placar"
            className="input"
          />
        </label>

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}

        <button className="btn btn-primary btn-block" disabled={busy}>
          {busy ? 'Entrando…' : 'Jogar'}
        </button>
      </form>
    </main>
  );
}

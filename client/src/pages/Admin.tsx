import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Logo } from '../components/common';
import { ApiError, api, hostTokens, pinStore } from '../lib/api';
import { emit } from '../lib/socket';
import type { Quiz, QuizSummary } from '../lib/types';

/** Pede o PIN do servidor (HOOT_PIN) uma vez e guarda no navegador. */
export function PinGate({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'checking' | 'ok' | 'ask'>('checking');
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    try {
      await api('/api/auth', { method: 'POST' });
      setStatus('ok');
      return true;
    } catch {
      setStatus('ask');
      return false;
    }
  }, []);

  useEffect(() => {
    void check();
  }, [check]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    pinStore.set(pin.trim());
    if (!(await check())) {
      pinStore.clear();
      setError('PIN incorreto.');
    }
  }

  if (status === 'ok') return <>{children}</>;
  return (
    <main className="screen admin admin-gate">
      {status === 'ask' && (
        <form className="gate-card" onSubmit={submit}>
          <Logo tone="marinho" />
          <label className="field">
            <span className="field-label">PIN de acesso</span>
            <input
              className="input"
              type="password"
              inputMode="numeric"
              autoFocus
              value={pin}
              onChange={(e) => setPin(e.target.value)}
            />
          </label>
          {error && <p className="form-error">{error}</p>}
          <button className="btn btn-primary btn-block">Entrar</button>
        </form>
      )}
    </main>
  );
}

export function AdminHeader({ children }: { children?: ReactNode }) {
  return (
    <header className="admin-top">
      <Link to="/admin" className="admin-brand" aria-label="Início do painel">
        <Logo tone="marinho" />
        <span className="rotulo">Hoot</span>
      </Link>
      <div className="admin-top-actions">{children}</div>
    </header>
  );
}

export default function Admin() {
  const navigate = useNavigate();
  const location = useLocation();
  const [quizzes, setQuizzes] = useState<QuizSummary[] | null>(null);
  const [error, setError] = useState<string | null>(
    (location.state as { notice?: string } | null)?.notice || null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  const load = useCallback(() => {
    api<QuizSummary[]>('/api/quizzes')
      .then(setQuizzes)
      .catch((e: ApiError) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  async function present(id: string) {
    setBusy(id);
    const r = await emit<{ ok: true; code: string; hostToken: string } | { ok: false; error: string }>('host:create', {
      quizId: id,
      pin: pinStore.get(),
    });
    setBusy(null);
    if (!r.ok) return setError(r.error);
    hostTokens.set(r.code, r.hostToken);
    navigate(`/apresentar/${r.code}`);
  }

  async function duplicate(id: string) {
    try {
      const q = await api<Quiz>(`/api/quizzes/${id}`);
      await api('/api/quizzes', { method: 'POST', body: JSON.stringify({ ...q, title: `${q.title} (cópia)` }) });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function remove(id: string) {
    if (confirmDelete !== id) return setConfirmDelete(id);
    setConfirmDelete(null);
    try {
      await api(`/api/quizzes/${id}`, { method: 'DELETE' });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <main className="screen admin">
      <AdminHeader>
        <Link to="/admin/quiz/novo" className="btn btn-primary">
          Novo quiz
        </Link>
      </AdminHeader>

      <section className="admin-body">
        <h1 className="admin-title">Seus quizzes</h1>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {quizzes === null ? (
          <p className="admin-muted">Carregando…</p>
        ) : quizzes.length === 0 ? (
          <div className="admin-empty">
            <p>Nenhum quiz ainda.</p>
            <Link to="/admin/quiz/novo" className="btn btn-primary">
              Criar o primeiro
            </Link>
          </div>
        ) : (
          <ul className="quiz-list">
            {quizzes.map((q) => (
              <li key={q.id} className="quiz-item">
                <div className="quiz-info">
                  <Link to={`/admin/quiz/${q.id}`} className="quiz-name">
                    {q.title}
                  </Link>
                  <span className="admin-muted">
                    {q.questionCount} {q.questionCount === 1 ? 'pergunta' : 'perguntas'} · editado em{' '}
                    {new Date(q.updatedAt).toLocaleDateString('pt-BR')}
                  </span>
                </div>
                <div className="quiz-actions">
                  <button className="btn btn-link" onClick={() => void remove(q.id)}>
                    {confirmDelete === q.id ? 'Confirmar exclusão' : 'Excluir'}
                  </button>
                  <button className="btn btn-link" onClick={() => void duplicate(q.id)}>
                    Duplicar
                  </button>
                  <Link to={`/admin/quiz/${q.id}`} className="btn btn-secondary">
                    Editar
                  </Link>
                  <button className="btn btn-primary" disabled={busy === q.id} onClick={() => void present(q.id)}>
                    {busy === q.id ? 'Abrindo…' : 'Apresentar'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}

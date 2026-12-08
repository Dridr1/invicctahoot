import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Shape, SHAPE_NAMES } from '../components/Shape';
import { ApiError, api } from '../lib/api';
import type { PointsMode, Question, Quiz } from '../lib/types';
import { AdminHeader } from './Admin';

const TIMES = [5, 10, 20, 30, 60, 90, 120];
const POINTS: { value: PointsMode; label: string }[] = [
  { value: 'standard', label: 'Normal' },
  { value: 'double', label: 'Em dobro' },
  { value: 'none', label: 'Sem pontos' },
];

const newQuestion = (): Question => ({
  id: crypto.randomUUID(),
  text: '',
  options: ['', '', '', ''],
  correct: 0,
  timeLimit: 20,
  points: 'standard',
});

type Draft = Pick<Quiz, 'title' | 'questions'>;

export default function Editor() {
  const { id } = useParams();
  const isNew = !id || id === 'novo';
  const navigate = useNavigate();
  const [draft, setDraft] = useState<Draft | null>(isNew ? { title: '', questions: [newQuestion()] } : null);
  const [dirty, setDirty] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const lastAdded = useRef<string | null>(null);

  useEffect(() => {
    if (isNew) return;
    api<Quiz>(`/api/quizzes/${id}`)
      .then((q) => setDraft({ title: q.title, questions: q.questions }))
      .catch((e: ApiError) => setErrors(e.messages));
  }, [id, isNew]);

  // Aviso ao fechar a aba com alterações não salvas.
  useEffect(() => {
    if (!dirty) return;
    const onUnload = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [dirty]);

  const update = (fn: (d: Draft) => Draft) => {
    setDraft((d) => (d ? fn(d) : d));
    setDirty(true);
    setSavedAt(null);
  };
  const updateQ = (qid: string, patch: Partial<Question>) =>
    update((d) => ({ ...d, questions: d.questions.map((q) => (q.id === qid ? { ...q, ...patch } : q)) }));

  const save = useCallback(async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const saved = await api<Quiz>(isNew ? '/api/quizzes' : `/api/quizzes/${id}`, {
        method: isNew ? 'POST' : 'PUT',
        body: JSON.stringify(draft),
      });
      setErrors([]);
      setDirty(false);
      setSavedAt(Date.now());
      if (isNew) navigate(`/admin/quiz/${saved.id}`, { replace: true });
    } catch (e) {
      setErrors(e instanceof ApiError ? e.messages : ['Não foi possível salvar.']);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } finally {
      setSaving(false);
    }
  }, [draft, saving, isNew, id, navigate]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 's') {
        e.preventDefault();
        void save();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [save]);

  // Leva o foco para a pergunta recém-adicionada.
  useEffect(() => {
    if (!lastAdded.current) return;
    document.getElementById(`q-${lastAdded.current}`)?.focus();
    lastAdded.current = null;
  });

  function add(after?: number) {
    const q = newQuestion();
    lastAdded.current = q.id;
    update((d) => {
      const qs = [...d.questions];
      qs.splice(after === undefined ? qs.length : after + 1, 0, q);
      return { ...d, questions: qs };
    });
  }
  function duplicate(i: number) {
    const q = { ...draft!.questions[i], id: crypto.randomUUID(), options: [...draft!.questions[i].options] };
    update((d) => {
      const qs = [...d.questions];
      qs.splice(i + 1, 0, q);
      return { ...d, questions: qs };
    });
  }
  function move(i: number, dir: -1 | 1) {
    update((d) => {
      const qs = [...d.questions];
      const j = i + dir;
      if (j < 0 || j >= qs.length) return d;
      [qs[i], qs[j]] = [qs[j], qs[i]];
      return { ...d, questions: qs };
    });
  }
  function remove(i: number) {
    update((d) => ({ ...d, questions: d.questions.filter((_, k) => k !== i) }));
  }

  return (
    <main className="screen admin">
      <AdminHeader>
        <span className="admin-muted save-status" aria-live="polite">
          {saving ? 'Salvando…' : savedAt ? 'Salvo' : dirty ? 'Alterações não salvas' : ''}
        </span>
        <Link to="/admin" className="btn btn-secondary">
          Voltar
        </Link>
        <button className="btn btn-primary" onClick={() => void save()} disabled={!draft || saving}>
          Salvar
        </button>
      </AdminHeader>

      <section className="admin-body editor">
        {errors.length > 0 && (
          <ul className="form-error error-list" role="alert">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {!draft ? (
          <p className="admin-muted">Carregando…</p>
        ) : (
          <>
            <label className="field">
              <span className="field-label">Título do quiz</span>
              <input
                className="input input-title"
                value={draft.title}
                maxLength={120}
                autoFocus={isNew}
                placeholder="Ex.: Integração da equipe comercial"
                onChange={(e) => update((d) => ({ ...d, title: e.target.value }))}
              />
            </label>

            <ol className="q-list">
              {draft.questions.map((q, i) => (
                <li key={q.id} className="q-card">
                  <div className="q-head">
                    <span className="rotulo">Pergunta {i + 1}</span>
                    <div className="q-tools">
                      <button className="btn btn-link" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">
                        ↑
                      </button>
                      <button
                        className="btn btn-link"
                        onClick={() => move(i, 1)}
                        disabled={i === draft.questions.length - 1}
                        aria-label="Descer"
                      >
                        ↓
                      </button>
                      <button className="btn btn-link" onClick={() => duplicate(i)}>
                        Duplicar
                      </button>
                      <button className="btn btn-link" onClick={() => remove(i)} disabled={draft.questions.length === 1}>
                        Remover
                      </button>
                    </div>
                  </div>

                  <textarea
                    id={`q-${q.id}`}
                    className="input q-text"
                    rows={2}
                    maxLength={240}
                    placeholder="Escreva a pergunta"
                    value={q.text}
                    onChange={(e) => updateQ(q.id, { text: e.target.value })}
                  />

                  <div className="q-options">
                    {q.options.map((opt, k) => (
                      <div key={k} className={`q-opt ${q.correct === k ? 'q-opt-right' : ''}`}>
                        <span className={`q-opt-shape tile-${k}`} title={SHAPE_NAMES[k]}>
                          <Shape index={k} size={20} />
                        </span>
                        <input
                          className="input"
                          value={opt}
                          maxLength={90}
                          placeholder={k < 2 ? `Alternativa ${k + 1}` : `Alternativa ${k + 1} (opcional)`}
                          onChange={(e) =>
                            updateQ(q.id, { options: q.options.map((o, j) => (j === k ? e.target.value : o)) })
                          }
                        />
                        <button
                          type="button"
                          className="q-correct"
                          aria-pressed={q.correct === k}
                          onClick={() => updateQ(q.id, { correct: k })}
                          title="Marcar como correta"
                        >
                          {q.correct === k ? '✓ Correta' : 'Correta?'}
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="q-settings">
                    <div className="seg" role="group" aria-label="Tempo">
                      <span className="field-label">Tempo</span>
                      {TIMES.map((t) => (
                        <button
                          key={t}
                          type="button"
                          aria-pressed={q.timeLimit === t}
                          onClick={() => updateQ(q.id, { timeLimit: t })}
                        >
                          {t % 60 ? `${t}s` : `${t / 60}min`}
                        </button>
                      ))}
                    </div>
                    <div className="seg" role="group" aria-label="Pontos">
                      <span className="field-label">Pontos</span>
                      {POINTS.map((p) => (
                        <button
                          key={p.value}
                          type="button"
                          aria-pressed={q.points === p.value}
                          onClick={() => updateQ(q.id, { points: p.value })}
                        >
                          {p.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <button className="q-insert" onClick={() => add(i)} aria-label={`Inserir pergunta depois da ${i + 1}`}>
                    + Inserir pergunta aqui
                  </button>
                </li>
              ))}
            </ol>

            <button className="btn btn-secondary btn-block" onClick={() => add()}>
              Adicionar pergunta
            </button>
          </>
        )}
      </section>
    </main>
  );
}

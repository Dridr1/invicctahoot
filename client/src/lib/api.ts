const PIN_KEY = 'hoot:pin';

export const pinStore = {
  get: () => localStorage.getItem(PIN_KEY) ?? '',
  set: (pin: string) => localStorage.setItem(PIN_KEY, pin),
  clear: () => localStorage.removeItem(PIN_KEY),
};

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly messages: string[],
  ) {
    super(messages.join('\n'));
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: { 'content-type': 'application/json', 'x-hoot-pin': pinStore.get(), ...init.headers },
  });
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const msg = body?.message ?? 'Algo deu errado. Tente de novo.';
    throw new ApiError(res.status, Array.isArray(msg) ? msg : [String(msg)]);
  }
  return res.status === 204 ? (undefined as T) : ((await res.json()) as T);
}

/** Sessão do participante: o token permite voltar ao jogo depois de recarregar a página. */
const PLAYER_KEY = 'hoot:player';
export const playerSession = {
  get: (): { code: string; token: string } | null => {
    try {
      return JSON.parse(localStorage.getItem(PLAYER_KEY) ?? 'null');
    } catch {
      return null;
    }
  },
  set: (v: { code: string; token: string }) => localStorage.setItem(PLAYER_KEY, JSON.stringify(v)),
  clear: () => localStorage.removeItem(PLAYER_KEY),
};

export const hostTokens = {
  get: (code: string) => localStorage.getItem(`hoot:host:${code}`),
  set: (code: string, token: string) => localStorage.setItem(`hoot:host:${code}`, token),
  clear: (code: string) => localStorage.removeItem(`hoot:host:${code}`),
};

export const PUBLIC_HOST = 'hoot.invicctaimobiliaria.com.br';

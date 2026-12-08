import { timingSafeEqual } from 'node:crypto';

export const config = {
  port: Number(process.env.PORT ?? 3000),
  dataDir: process.env.DATA_DIR ?? './data',
  /** PIN para criar quizzes e apresentar. Vazio = aberto (só para desenvolvimento). */
  adminPin: (process.env.HOOT_PIN ?? '').trim(),
  publicUrl: (process.env.PUBLIC_URL ?? 'https://hoot.invicctaimobiliaria.com.br').replace(/\/$/, ''),
  clientDir: process.env.CLIENT_DIR ?? '',
};

export function pinMatches(given: unknown): boolean {
  if (!config.adminPin) return true;
  if (typeof given !== 'string') return false;
  const a = Buffer.from(given.trim());
  const b = Buffer.from(config.adminPin);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * As quatro formas das alternativas saem do próprio símbolo Djed da Inviccta:
 * o topo, as travessas, o portal e a base. Forma + cor + posição identificam
 * cada alternativa, sem depender só da cor.
 */
export const SHAPE_NAMES = ['Topo', 'Travessas', 'Portal', 'Base'] as const;

export function Shape({ index, size = 32 }: { index: number; size?: number }) {
  return (
    <svg className="shape" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="currentColor">
      {index === 0 && <path d="M3 19.5 L8 5 H16 L21 19.5 Z" />}
      {index === 1 && (
        <>
          <rect x="2" y="4" width="20" height="4" rx="0.6" />
          <rect x="5" y="10" width="14" height="4" rx="0.6" />
          <rect x="8" y="16" width="8" height="4" rx="0.6" />
        </>
      )}
      {index === 2 && <path d="M4 21 V3 H20 V21 H14.5 V9 H9.5 V21 Z" />}
      {index === 3 && <rect x="4" y="4" width="16" height="16" rx="1" />}
    </svg>
  );
}

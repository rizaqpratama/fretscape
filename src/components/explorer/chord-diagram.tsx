import type { ChordVoicing } from "@/engine/theory/chord-voicings";

/**
 * Classic vertical chord chart: low E on the left, nut (or base fret) on top, dots with finger
 * numbers, × / ○ above muted and open strings, the index barre as a bar, roots highlighted.
 */
export function ChordDiagram({ voicing, size = 1 }: { voicing: ChordVoicing; size?: number }) {
  const strings = voicing.frets.length;
  const rows = 4;
  const gap = 14 * size;
  const rowH = 17 * size;
  const left = 18 * size;
  const top = 18 * size;
  const width = left + gap * (strings - 1) + 12 * size;
  const height = top + rowH * rows + 8 * size;
  const fretted = voicing.notes.filter((n) => n.fret > 0).map((n) => n.fret);
  const maxF = fretted.length ? Math.max(...fretted) : 0;
  const base = maxF <= rows ? 1 : voicing.position;
  // x for string index (0 = high e → rightmost).
  const xOf = (s: number) => left + gap * (strings - 1 - s);
  const yOf = (fret: number) => top + rowH * (fret - base) + rowH / 2;

  return (
    <svg width={width} height={height} role="img" aria-label={`${voicing.symbol} chord chart`} className="block">
      {/* nut or base-fret label */}
      {base === 1 ? (
        <rect x={left - 1} y={top - 3} width={gap * (strings - 1) + 2} height={3} fill="var(--foreground)" />
      ) : (
        <text x={left - 5} y={top + rowH / 2 + 3} textAnchor="end" fontSize={8 * size} fill="var(--muted)">
          {base}fr
        </text>
      )}
      {Array.from({ length: rows + 1 }, (_, r) => (
        <line key={`f${r}`} x1={left} x2={left + gap * (strings - 1)} y1={top + r * rowH} y2={top + r * rowH} stroke="#4a4f57" />
      ))}
      {Array.from({ length: strings }, (_, s) => (
        <line key={`s${s}`} x1={xOf(s)} x2={xOf(s)} y1={top} y2={top + rows * rowH} stroke="#6b707a" />
      ))}
      {voicing.frets.map((f, s) =>
        f === null ? (
          <text key={`m${s}`} x={xOf(s)} y={top - 6} textAnchor="middle" fontSize={9 * size} fill="var(--muted)">
            ×
          </text>
        ) : f === 0 ? (
          <circle key={`o${s}`} cx={xOf(s)} cy={top - 9} r={3.2 * size} fill="none" stroke="var(--foreground)" strokeWidth={1.2} />
        ) : null,
      )}
      {voicing.barre && (
        <rect
          x={xOf(voicing.barre.fromString) - 5 * size}
          y={yOf(voicing.barre.fret) - 5.5 * size}
          width={xOf(voicing.barre.toString) - xOf(voicing.barre.fromString) + 10 * size}
          height={11 * size}
          rx={5.5 * size}
          fill="var(--foreground)"
          opacity={0.9}
        />
      )}
      {voicing.notes
        .filter((n) => n.fret > 0)
        .map((n) => {
          const inBarre = voicing.barre && n.finger === 1 && n.fret === voicing.barre.fret;
          const root = n.interval === 0;
          return (
            <g key={`n${n.string}`}>
              {!inBarre && (
                <circle cx={xOf(n.string)} cy={yOf(n.fret)} r={5.5 * size} fill={root ? "var(--accent)" : "var(--foreground)"} />
              )}
              {inBarre && root && <circle cx={xOf(n.string)} cy={yOf(n.fret)} r={4 * size} fill="var(--accent)" />}
              {n.finger !== undefined && (
                <text
                  x={xOf(n.string)}
                  y={yOf(n.fret) + 3 * size}
                  textAnchor="middle"
                  fontSize={8 * size}
                  fontWeight={700}
                  fill={root ? "var(--accent-foreground)" : "var(--background)"}
                >
                  {n.finger}
                </text>
              )}
            </g>
          );
        })}
    </svg>
  );
}

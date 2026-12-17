import { Loader2, Square } from "lucide-react";
import type { ScanProgress } from "../types";

interface ScanProgressViewProps {
  rootDir: string;
  progress: ScanProgress | null;
  onCancel: () => void;
}

const PHASE_LABELS: Record<ScanProgress["phase"], { step: number; title: string; desc: string }> = {
  walking: {
    step: 1,
    title: "Recorriendo carpetas y agrupando por tamaño",
    desc: "Descartando archivos con tamaño único sin leer su contenido por red...",
  },
  partial_hash: {
    step: 2,
    title: "Calculando huella rápida (primeros y últimos 16 KB)",
    desc: "Filtrando candidatos que comparten el mismo peso exacto...",
  },
  full_hash: {
    step: 3,
    title: "Verificación criptográfica BLAKE3 completa",
    desc: "Confirmando bit a bit los duplicados exactos...",
  },
  finalizing: {
    step: 4,
    title: "Organizando grupos y carpetas origen",
    desc: "Leyendo dimensiones desde cabeceras y preparando la vista...",
  },
};

export function ScanProgressView({ rootDir, progress, onCancel }: ScanProgressViewProps) {
  const phaseKey = progress?.phase ?? "walking";
  const phase = PHASE_LABELS[phaseKey];
  const pct =
    progress && progress.total > 0
      ? Math.min(100, Math.round((progress.processed / progress.total) * 100))
      : null;

  return (
    <main className="flex flex-1 items-center justify-center px-6">
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-7 shadow-xs">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
            <div>
              <p className="text-xs font-medium text-amber-700">
                Fase {phase.step} de 4
              </p>
              <h2 className="text-base font-semibold text-stone-900">
                {phase.title}
              </h2>
            </div>
          </div>

          <button
            type="button"
            onClick={onCancel}
            className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 px-2.5 py-1 text-xs font-medium text-stone-600 transition hover:bg-stone-50"
          >
            <Square className="h-3 w-3 fill-current text-rose-600" />
            Cancelar
          </button>
        </div>

        <p className="mt-3 text-xs text-stone-500">{phase.desc}</p>

        {/* Progress Bar */}
        <div className="mt-5">
          <div className="h-2 w-full overflow-hidden rounded-full bg-stone-100">
            {pct !== null ? (
              <div
                className="h-full rounded-full bg-amber-500 transition-all duration-200"
                style={{ width: `${pct}%` }}
              />
            ) : (
              <div className="h-full w-1/3 animate-pulse rounded-full bg-amber-500/80" />
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-xs text-stone-500 tabular-nums">
            <span>
              Fotos detectadas:{" "}
              <strong className="font-semibold text-stone-800">
                {(progress?.filesFound ?? 0).toLocaleString("es-ES")}
              </strong>
            </span>
            {progress && progress.total > 0 && (
              <span>
                {progress.processed.toLocaleString("es-ES")} /{" "}
                {progress.total.toLocaleString("es-ES")} ({pct}%)
              </span>
            )}
          </div>
        </div>

        <div className="mt-4 rounded-lg bg-stone-50 px-3 py-2">
          <p className="truncate font-mono-path text-[11px] text-stone-500">
            {progress?.currentPath || rootDir}
          </p>
        </div>
      </div>
    </main>
  );
}

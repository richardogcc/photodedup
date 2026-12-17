import {
  Eye,
  FileText,
  Film,
  Fingerprint,
  FolderOpen,
  FolderSearch,
  Image as ImageIcon,
  Layers2,
  ShieldCheck,
  SlidersHorizontal,
  Zap,
} from "lucide-react";
import type { RuntimeMode } from "../api/backend";
import type { MediaFilter, ScanMode } from "../types";

interface EmptyWelcomeProps {
  runtimeMode: RuntimeMode;
  defaultNasRoot: string | null;
  scanMode: ScanMode;
  onScanModeChange: (mode: ScanMode) => void;
  mediaFilter: MediaFilter;
  onMediaFilterChange: (filter: MediaFilter) => void;
  onPickFolder: () => void;
  onScanDefaultNas?: () => void;
}

const MEDIA_PILLS: Array<{
  id: MediaFilter;
  label: string;
  icon: typeof ImageIcon;
}> = [
  { id: "photos", label: "Solo fotos", icon: ImageIcon },
  { id: "videos", label: "Solo vídeos", icon: Film },
  { id: "all", label: "Fotos + Vídeos", icon: Layers2 },
];

const MODE_CARDS: Array<{
  id: ScanMode;
  title: string;
  desc: string;
  icon: typeof Fingerprint;
}> = [
  {
    id: "exact",
    title: "Exacto (BLAKE3)",
    desc: "Copias idénticas bit a bit (fotos y vídeos). Rápido y 100% seguro.",
    icon: Fingerprint,
  },
  {
    id: "filename",
    title: "Mismo nombre",
    desc: "Instantáneo. Detecta HEIC vs JPG, cambios EXIF o sufijos (1).",
    icon: FileText,
  },
  {
    id: "visual",
    title: "Visual (dHash)",
    desc: "Miniaturas EXIF en fotos y 3 fotogramas clave + duración en vídeos.",
    icon: Eye,
  },
];

export function EmptyWelcome({
  runtimeMode,
  defaultNasRoot,
  scanMode,
  onScanModeChange,
  mediaFilter,
  onMediaFilterChange,
  onPickFolder,
  onScanDefaultNas,
}: EmptyWelcomeProps) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-10">
      <div className="w-full max-w-2xl">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-8 shadow-xs dark:border-zinc-800 dark:bg-[#141417]">
          <div className="flex flex-col items-start gap-5">
            <div className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-600 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-300">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  runtimeMode === "server" ? "bg-emerald-500" : "bg-amber-500"
                }`}
              />
              {runtimeMode === "server"
                ? `Ejecutándose en Docker directamente en tu NAS (${defaultNasRoot ?? "/photos"})`
                : "Optimizado para Ugreen NAS / SMB · macOS, Windows y Linux"}
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
                Limpia fotos y vídeos duplicados entre dispositivos sin miedo
              </h2>
              <p className="text-sm leading-relaxed text-stone-600 dark:text-zinc-400">
                Selecciona qué tipo de archivos analizar, elige el modo de
                detección y decide en bloque qué carpeta conservar.
              </p>
            </div>

            {/* Media Type Selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-stone-500 dark:text-zinc-400">
                Analizar:
              </span>
              <div
                className="inline-flex items-center rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-zinc-800 dark:bg-[#1B1B1F]"
                role="group"
                aria-label="Tipo de contenido a analizar"
              >
                {MEDIA_PILLS.map((opt) => {
                  const Icon = opt.icon;
                  const active = mediaFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onMediaFilterChange(opt.id)}
                      className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
                        active
                          ? "bg-white text-stone-900 shadow-2xs dark:bg-zinc-800 dark:text-amber-400"
                          : "text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Mode Cards */}
            <div className="grid w-full gap-2.5 sm:grid-cols-3">
              {MODE_CARDS.map((card) => {
                const Icon = card.icon;
                const active = scanMode === card.id;
                return (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => onScanModeChange(card.id)}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-amber-500/80 bg-amber-50/60 dark:border-amber-500/70 dark:bg-amber-500/10"
                        : "border-stone-200 bg-stone-50/50 hover:border-stone-300 dark:border-zinc-800 dark:bg-[#1B1B1F]/70 dark:hover:border-zinc-700"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`h-4 w-4 ${
                          active
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-stone-500 dark:text-zinc-400"
                        }`}
                      />
                      <span className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                        {card.title}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-snug text-stone-500 dark:text-zinc-400">
                      {card.desc}
                    </p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              {runtimeMode === "server" && onScanDefaultNas ? (
                <>
                  <button
                    id="btn-welcome-scan-nas"
                    type="button"
                    onClick={onScanDefaultNas}
                    className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.99] dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
                  >
                    <FolderOpen className="h-4 w-4 text-amber-400 dark:text-zinc-950" />
                    Escanear {defaultNasRoot ?? "/photos"} ahora
                  </button>
                  <button
                    id="btn-welcome-pick-folder"
                    type="button"
                    onClick={onPickFolder}
                    className="inline-flex items-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-2.5 text-sm font-medium text-stone-700 transition hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <FolderSearch className="h-4 w-4 text-amber-500" />
                    Elegir subcarpeta...
                  </button>
                </>
              ) : (
                <button
                  id="btn-welcome-pick-folder"
                  type="button"
                  onClick={onPickFolder}
                  className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.99] dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
                >
                  <FolderOpen className="h-4 w-4 text-amber-400 dark:text-zinc-950" />
                  {runtimeMode === "demo"
                    ? "Abrir biblioteca de ejemplo (Ugreen NAS)"
                    : "Seleccionar carpeta de fotos y vídeos..."}
                </button>
              )}
            </div>

            <p className="text-xs text-stone-500 dark:text-zinc-400">
              Ignora automáticamente{" "}
              <code className="font-mono-path text-stone-700 dark:text-zinc-300">
                ._*
              </code>
              ,{" "}
              <code className="font-mono-path text-stone-700 dark:text-zinc-300">
                @eaDir
              </code>{" "}
              y{" "}
              <code className="font-mono-path text-stone-700 dark:text-zinc-300">
                #recycle
              </code>
              .
            </p>
          </div>

          <div className="mt-7 grid gap-4 border-t border-stone-100 pt-6 dark:border-zinc-800/80 sm:grid-cols-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-zinc-200">
                <Zap className="h-3.5 w-3.5 text-amber-500" />
                Motor Rust paralelo + caché
              </div>
              <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                Recorrido paralelo, miniaturas EXIF y caché SQLite persistente.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-zinc-200">
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-500" />
                Prioridad por carpeta
              </div>
              <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                Ordena tus carpetas origen y selecciona miles de duplicados en un clic.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800 dark:text-zinc-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                Cuarentena reversible
              </div>
              <p className="text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                Mueve copias a{" "}
                <code className="font-mono-path">_photodedup_quarantine</code> con
                restauración en 1 clic.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

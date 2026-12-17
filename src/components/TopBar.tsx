import {
  ArchiveRestore,
  Database,
  Eye,
  FileText,
  Film,
  Fingerprint,
  FolderOpen,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  Layers2,
  Moon,
  RefreshCw,
  Square,
  Sun,
} from "lucide-react";
import type { RuntimeMode } from "../api/backend";
import type { MediaFilter, ScanMode } from "../types";

interface TopBarProps {
  runtimeMode: RuntimeMode;
  rootDir: string | null;
  scanMode: ScanMode;
  onScanModeChange: (mode: ScanMode) => void;
  mediaFilter: MediaFilter;
  onMediaFilterChange: (filter: MediaFilter) => void;
  scanning: boolean;
  quarantineCount: number;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onClearCache: () => void;
  onOpenGuide: () => void;
  onPickFolder: () => void;
  onRescan: () => void;
  onCancelScan: () => void;
  onOpenQuarantineHistory: () => void;
}

const MEDIA_OPTIONS: Array<{
  id: MediaFilter;
  label: string;
  hint: string;
  icon: typeof ImageIcon;
}> = [
  {
    id: "photos",
    label: "Fotos",
    hint: "Analizar solo fotografías",
    icon: ImageIcon,
  },
  {
    id: "videos",
    label: "Vídeos",
    hint: "Analizar solo vídeos (MP4, MOV, MKV, etc.)",
    icon: Film,
  },
  {
    id: "all",
    label: "Todo",
    hint: "Analizar fotos y vídeos en la misma pasada",
    icon: Layers2,
  },
];

const MODE_OPTIONS: Array<{
  id: ScanMode;
  label: string;
  hint: string;
  icon: typeof Fingerprint;
}> = [
  {
    id: "exact",
    label: "Exacto",
    hint: "Copias idénticas bit a bit (BLAKE3)",
    icon: Fingerprint,
  },
  {
    id: "filename",
    label: "Nombre",
    hint: "Mismo nombre base (detecta HEIC vs JPG, cambios EXIF o (1))",
    icon: FileText,
  },
  {
    id: "visual",
    label: "Visual",
    hint: "Visualmente idénticos aunque estén recomprimidos (dHash + fotogramas clave)",
    icon: Eye,
  },
];

export function TopBar({
  runtimeMode,
  rootDir,
  scanMode,
  onScanModeChange,
  mediaFilter,
  onMediaFilterChange,
  scanning,
  quarantineCount,
  darkMode,
  onToggleDarkMode,
  onClearCache,
  onOpenGuide,
  onPickFolder,
  onRescan,
  onCancelScan,
  onOpenQuarantineHistory,
}: TopBarProps) {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-2.5 border-b border-stone-200/90 bg-white/95 px-4 backdrop-blur-md dark:border-zinc-800/90 dark:bg-[#141417]/95">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-amber-400 shadow-xs dark:bg-zinc-800 dark:ring-1 dark:ring-zinc-700/80">
          <Layers className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-stone-900 dark:text-zinc-100">
              PhotoDedup
            </h1>
            {runtimeMode === "server" && (
              <span className="rounded-md border border-emerald-300/80 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300">
                Docker NAS
              </span>
            )}
            {runtimeMode === "demo" && (
              <span className="rounded-md border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/15 dark:text-amber-300">
                Vista previa
              </span>
            )}
          </div>
          <p className="text-[11px] text-stone-500 dark:text-zinc-400">
            NAS Photo &amp; Video Deduplicator
          </p>
        </div>
      </div>

      {/* Folder Picker + Media Filter + Mode Switcher */}
      <div className="flex min-w-0 flex-1 max-w-4xl items-center gap-2">
        <button
          id="btn-pick-folder"
          type="button"
          onClick={onPickFolder}
          disabled={scanning}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-stone-200 bg-stone-50/80 px-2.5 py-1.5 text-left transition hover:border-stone-300 hover:bg-stone-100/80 disabled:opacity-60 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:hover:border-zinc-700 dark:hover:bg-zinc-800/80"
          title={rootDir ?? "Seleccionar carpeta raíz de fotos y vídeos"}
        >
          <FolderOpen className="h-4 w-4 shrink-0 text-amber-500" />
          <span className="truncate font-mono-path text-xs text-stone-700 dark:text-zinc-200">
            {rootDir ?? "Seleccionar carpeta del NAS o directorio local..."}
          </span>
        </button>

        {/* Media Type Segmented Control (Fotos | Vídeos | Todo) */}
        <div
          className="hidden md:flex shrink-0 items-center rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-zinc-800 dark:bg-[#1B1B1F]"
          role="group"
          aria-label="Tipo de archivos"
        >
          {MEDIA_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = mediaFilter === opt.id;
            return (
              <button
                key={opt.id}
                id={`btn-media-${opt.id}`}
                type="button"
                disabled={scanning}
                title={opt.hint}
                onClick={() => onMediaFilterChange(opt.id)}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                  active
                    ? "bg-white text-stone-900 shadow-2xs dark:bg-zinc-800 dark:text-amber-400"
                    : "text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-3 w-3" />
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Scan Mode Segmented Control */}
        <div
          className="hidden sm:flex shrink-0 items-center rounded-lg border border-stone-200 bg-stone-100/90 p-0.5 dark:border-zinc-800 dark:bg-[#1B1B1F]"
          role="group"
          aria-label="Modo de detección"
        >
          {MODE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = scanMode === opt.id;
            return (
              <button
                key={opt.id}
                id={`btn-mode-${opt.id}`}
                type="button"
                disabled={scanning}
                title={opt.hint}
                onClick={() => onScanModeChange(opt.id)}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-medium transition disabled:opacity-50 ${
                  active
                    ? "bg-white text-stone-900 shadow-2xs dark:bg-zinc-800 dark:text-amber-400"
                    : "text-stone-500 hover:text-stone-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                <Icon className="h-3 w-3" />
                {opt.label}
              </button>
            );
          })}
        </div>

        {scanning ? (
          <button
            id="btn-cancel-scan"
            type="button"
            onClick={onCancelScan}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-300 dark:hover:bg-rose-500/25"
          >
            <Square className="h-3.5 w-3.5 fill-current" />
            Detener
          </button>
        ) : (
          rootDir && (
            <button
              id="btn-rescan"
              type="button"
              onClick={onRescan}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-stone-800 dark:bg-amber-500 dark:text-zinc-950 dark:font-semibold dark:hover:bg-amber-400"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Escanear
            </button>
          )
        )}
      </div>

      {/* Right Controls: Guide + Clear Cache + Theme Toggle + Quarantine */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          id="btn-open-guide"
          type="button"
          onClick={onOpenGuide}
          title="Guía rápida de uso"
          className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-amber-400"
        >
          <HelpCircle className="h-3.5 w-3.5" />
          <span className="hidden md:inline">Guía</span>
        </button>

        <button
          id="btn-clear-cache"
          type="button"
          onClick={onClearCache}
          disabled={scanning}
          title="Vaciar caché local SQLite (forzar recálculo de hashes)"
          aria-label="Vaciar caché local SQLite"
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-500 transition hover:border-stone-300 hover:bg-stone-50 hover:text-stone-900 disabled:opacity-45 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-400 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-amber-400"
        >
          <Database className="h-3.5 w-3.5" />
        </button>

        <button
          id="btn-toggle-theme"
          type="button"
          onClick={onToggleDarkMode}
          title={darkMode ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
          aria-label={darkMode ? "Cambiar a tema claro" : "Cambiar a tema oscuro"}
          className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-stone-200 bg-white text-stone-600 transition hover:border-stone-300 hover:bg-stone-50 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:hover:border-zinc-700 dark:hover:bg-zinc-800 dark:hover:text-amber-400"
        >
          {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
        </button>

        <button
          id="btn-quarantine-history"
          type="button"
          onClick={onOpenQuarantineHistory}
          disabled={!rootDir}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 shadow-2xs transition hover:border-stone-300 hover:bg-stone-50 disabled:opacity-45 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
        >
          <ArchiveRestore className="h-3.5 w-3.5 text-stone-500 dark:text-zinc-400" />
          <span>Cuarentena</span>
          {quarantineCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-semibold text-amber-900 tabular-nums dark:bg-amber-500/20 dark:text-amber-300">
              {quarantineCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}

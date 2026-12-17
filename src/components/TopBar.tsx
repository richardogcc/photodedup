import {
  ArchiveRestore,
  FolderOpen,
  Layers,
  RefreshCw,
  Square,
} from "lucide-react";
import { isTauriRuntime } from "../api/backend";

interface TopBarProps {
  rootDir: string | null;
  scanning: boolean;
  quarantineCount: number;
  onPickFolder: () => void;
  onRescan: () => void;
  onCancelScan: () => void;
  onOpenQuarantineHistory: () => void;
}

export function TopBar({
  rootDir,
  scanning,
  quarantineCount,
  onPickFolder,
  onRescan,
  onCancelScan,
  onOpenQuarantineHistory,
}: TopBarProps) {
  const isDemo = !isTauriRuntime();

  return (
    <header className="flex h-14 shrink-0 items-center justify-between gap-4 border-b border-stone-200/90 bg-white/90 px-4 backdrop-blur-md">
      {/* Brand */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-stone-900 text-amber-400 shadow-xs">
          <Layers className="h-4 w-4" />
        </div>
        <div className="leading-tight">
          <div className="flex items-center gap-2">
            <h1 className="text-sm font-semibold tracking-tight text-stone-900">
              PhotoDedup
            </h1>
            {isDemo && (
              <span className="rounded-md border border-amber-300/80 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800">
                Modo vista previa
              </span>
            )}
          </div>
          <p className="text-[11px] text-stone-500">
            Duplicados exactos · BLAKE3
          </p>
        </div>
      </div>

      {/* Folder Picker Pill */}
      <div className="flex min-w-0 flex-1 max-w-2xl items-center gap-2">
        <button
          id="btn-pick-folder"
          type="button"
          onClick={onPickFolder}
          disabled={scanning}
          className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg border border-stone-200 bg-stone-50/80 px-3 py-1.5 text-left transition hover:border-stone-300 hover:bg-stone-100/80 disabled:opacity-60"
          title={rootDir ?? "Seleccionar carpeta raíz de fotos"}
        >
          <FolderOpen className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="truncate font-mono-path text-xs text-stone-700">
            {rootDir ?? "Seleccionar carpeta del NAS o directorio local..."}
          </span>
        </button>

        {scanning ? (
          <button
            id="btn-cancel-scan"
            type="button"
            onClick={onCancelScan}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-700 transition hover:bg-rose-100"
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
              className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-medium text-white shadow-xs transition hover:bg-stone-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Reescanear
            </button>
          )
        )}
      </div>

      {/* Quarantine & Undo */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          id="btn-quarantine-history"
          type="button"
          onClick={onOpenQuarantineHistory}
          disabled={!rootDir}
          className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 shadow-2xs transition hover:border-stone-300 hover:bg-stone-50 disabled:opacity-45"
        >
          <ArchiveRestore className="h-3.5 w-3.5 text-stone-600" />
          <span>Cuarentena</span>
          {quarantineCount > 0 && (
            <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-100 px-1 text-[10px] font-semibold text-amber-900 tabular-nums">
              {quarantineCount}
            </span>
          )}
        </button>
      </div>
    </header>
  );
}

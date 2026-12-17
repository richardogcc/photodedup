import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  FolderTree,
  GitCompareArrows,
  Maximize2,
  RotateCcw,
  Sparkles,
  Trash2,
} from "lucide-react";
import type { FolderPair, FolderScope, FolderSummary } from "../types";
import { folderBadgeClass, formatBytes } from "../utils/format";

interface FolderPrioritySidebarProps {
  scope: FolderScope;
  onScopeChange: (scope: FolderScope) => void;
  orderedFolders: FolderSummary[];
  folderPairs: FolderPair[];
  activeFolderFilter: string | null;
  activePairFilter: FolderPair | null;
  onSelectFolderFilter: (folder: string | null) => void;
  onSelectPairFilter: (pair: FolderPair | null) => void;
  onMoveFolder: (index: number, direction: -1 | 1) => void;
  onApplyPriorityAll: () => void;
  onKeepFolder: (folder: string) => void;
  onDiscardFolder: (folder: string) => void;
  onQuickRule: (rule: "oldest" | "newest" | "shortest_path" | "largest") => void;
  onClearSelection: () => void;
  hasSelection: boolean;
}

export function FolderPrioritySidebar({
  scope,
  onScopeChange,
  orderedFolders,
  folderPairs,
  activeFolderFilter,
  activePairFilter,
  onSelectFolderFilter,
  onSelectPairFilter,
  onMoveFolder,
  onApplyPriorityAll,
  onKeepFolder,
  onDiscardFolder,
  onQuickRule,
  onClearSelection,
  hasSelection,
}: FolderPrioritySidebarProps) {
  return (
    <aside className="flex w-80 shrink-0 flex-col border-r border-stone-200/90 bg-white dark:border-zinc-800/90 dark:bg-[#141417]">
      {/* Header & Scope Toggle */}
      <div className="border-b border-stone-100 px-4 py-3.5 dark:border-zinc-800/80">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-stone-900 dark:text-zinc-100">
            <FolderTree className="h-3.5 w-3.5 text-amber-500" />
            Prioridad de carpetas
          </div>
          <span className="text-[11px] text-stone-400 dark:text-zinc-500 tabular-nums">
            {orderedFolders.length} origen{orderedFolders.length === 1 ? "" : "es"}
          </span>
        </div>

        <p className="mt-1 text-[11px] leading-snug text-stone-500 dark:text-zinc-400">
          Ordena de mayor a menor preferencia. La nº 1 se conserva primero.
        </p>

        <div className="mt-2.5 grid grid-cols-2 rounded-lg bg-stone-100 p-0.5 text-[11px] font-medium dark:bg-[#1B1B1F]">
          <button
            id="btn-scope-top"
            type="button"
            onClick={() => onScopeChange("top")}
            className={`rounded-md py-1 transition ${
              scope === "top"
                ? "bg-white text-stone-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-100"
                : "text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Carpeta raíz
          </button>
          <button
            id="btn-scope-parent"
            type="button"
            onClick={() => onScopeChange("parent")}
            className={`rounded-md py-1 transition ${
              scope === "parent"
                ? "bg-white text-stone-900 shadow-2xs dark:bg-zinc-800 dark:text-zinc-100"
                : "text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            Subcarpeta padre
          </button>
        </div>
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-4">
        <div className="space-y-1.5">
          {orderedFolders.map((item, idx) => {
            const isActiveFilter = activeFolderFilter === item.folder;
            return (
              <div
                key={item.folder}
                className={`group rounded-xl border p-2.5 transition ${
                  isActiveFilter
                    ? "border-amber-400/90 bg-amber-50/40 dark:border-amber-500/70 dark:bg-amber-500/10"
                    : "border-stone-200/80 bg-stone-50/40 hover:border-stone-300 hover:bg-white dark:border-zinc-800 dark:bg-[#1B1B1F]/60 dark:hover:border-zinc-700 dark:hover:bg-[#1B1B1F]"
                }`}
              >
                <div className="flex items-start gap-2">
                  <div className="flex flex-col items-center gap-0.5 pt-0.5">
                    <span className="flex h-5 w-5 items-center justify-center rounded-md bg-stone-900 text-[10px] font-semibold text-white tabular-nums dark:bg-zinc-700 dark:text-zinc-100">
                      {idx + 1}
                    </span>
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={() => onMoveFolder(idx, -1)}
                        disabled={idx === 0}
                        title="Subir prioridad"
                        className="rounded p-0.5 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 disabled:opacity-25 dark:text-zinc-500 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                      >
                        <ArrowUp className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onMoveFolder(idx, 1)}
                        disabled={idx === orderedFolders.length - 1}
                        title="Bajar prioridad"
                        className="rounded p-0.5 text-stone-400 hover:bg-stone-200/70 hover:text-stone-800 disabled:opacity-25 dark:text-zinc-500 dark:hover:bg-zinc-700 dark:hover:text-zinc-100"
                      >
                        <ArrowDown className="h-3 w-3" />
                      </button>
                    </div>
                  </div>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() =>
                        onSelectFolderFilter(isActiveFilter ? null : item.folder)
                      }
                      className="block w-full truncate text-left text-xs font-semibold text-stone-900 hover:text-amber-600 dark:text-zinc-100 dark:hover:text-amber-400"
                      title={`Filtrar por ${item.folder}`}
                    >
                      {item.folder}
                    </button>
                    <div className="mt-0.5 flex items-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                      <span>{item.duplicateFiles} copias</span>
                      <span>·</span>
                      <span>{formatBytes(item.totalBytes)}</span>
                    </div>

                    <div className="mt-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onKeepFolder(item.folder)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 text-[11px] font-medium text-emerald-800 transition hover:bg-emerald-100 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300 dark:hover:bg-emerald-500/20"
                        title="En todos los grupos donde aparezca esta carpeta, conservar su copia y descartar las demás"
                      >
                        <Check className="h-3 w-3" />
                        Conservar
                      </button>
                      <button
                        type="button"
                        onClick={() => onDiscardFolder(item.folder)}
                        className="inline-flex flex-1 items-center justify-center gap-1 rounded-md border border-rose-200 bg-rose-50/70 px-2 py-1 text-[11px] font-medium text-rose-700 transition hover:bg-rose-100 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300 dark:hover:bg-rose-500/20"
                        title="Marcar para cuarentena las copias en esta carpeta cuando exista copia en otra"
                      >
                        <Trash2 className="h-3 w-3" />
                        Descartar
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <button
          id="btn-apply-priority"
          type="button"
          onClick={onApplyPriorityAll}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-3.5 py-2.5 text-xs font-semibold text-zinc-950 shadow-xs transition hover:bg-amber-400 active:scale-[0.99]"
        >
          <Sparkles className="h-3.5 w-3.5" />
          Aplicar orden de prioridad a todo
        </button>

        {/* Quick Global Rules */}
        <div className="border-t border-stone-100 pt-3.5 dark:border-zinc-800/80">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-zinc-500">
              Reglas rápidas
            </span>
            {hasSelection && (
              <button
                id="btn-clear-selection"
                type="button"
                onClick={onClearSelection}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-stone-500 hover:text-stone-800 dark:text-zinc-400 dark:hover:text-zinc-100"
              >
                <RotateCcw className="h-3 w-3" />
                Limpiar
              </button>
            )}
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onQuickRule("largest")}
              className="col-span-2 inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Maximize2 className="h-3 w-3 text-amber-500" />
              Conservar mayor resolución / tamaño
            </button>
            <button
              type="button"
              onClick={() => onQuickRule("oldest")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              <Clock className="h-3 w-3 text-stone-500 dark:text-zinc-400" />
              Más antigua
            </button>
            <button
              type="button"
              onClick={() => onQuickRule("shortest_path")}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-stone-700 transition hover:border-stone-300 hover:bg-stone-50 dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:border-zinc-700 dark:hover:bg-zinc-800"
            >
              Ruta más corta
            </button>
          </div>
        </div>

        {/* Folder Overlap Pairs */}
        {folderPairs.length > 0 && (
          <div className="border-t border-stone-100 pt-3.5 dark:border-zinc-800/80">
            <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-zinc-500">
              <GitCompareArrows className="h-3.5 w-3.5" />
              Cruces entre carpetas
            </div>
            <div className="space-y-1">
              {folderPairs.slice(0, 8).map((pair) => {
                const isSelected = activePairFilter?.id === pair.id;
                const sameFolder = pair.folderA === pair.folderB;
                return (
                  <button
                    key={pair.id}
                    type="button"
                    onClick={() => onSelectPairFilter(isSelected ? null : pair)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                      isSelected
                        ? "border-amber-400 bg-amber-50/70 dark:border-amber-500/70 dark:bg-amber-500/15"
                        : "border-transparent hover:border-stone-200 hover:bg-stone-50 dark:hover:border-zinc-800 dark:hover:bg-[#1B1B1F]"
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1 text-[11px]">
                        <span
                          className={`truncate rounded border px-1.5 py-0.5 font-medium ${folderBadgeClass(pair.folderA)}`}
                        >
                          {pair.folderA}
                        </span>
                        <span className="text-stone-400 dark:text-zinc-500">
                          {sameFolder ? "(internos)" : "↔"}
                        </span>
                        {!sameFolder && (
                          <span
                            className={`truncate rounded border px-1.5 py-0.5 font-medium ${folderBadgeClass(pair.folderB)}`}
                          >
                            {pair.folderB}
                          </span>
                        )}
                      </div>
                    </div>
                    <span className="shrink-0 text-[11px] font-semibold text-stone-600 dark:text-zinc-300 tabular-nums">
                      {pair.groupCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

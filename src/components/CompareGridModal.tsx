import { Check, ExternalLink, EyeOff, Folder, Play, Trash2, X } from "lucide-react";
import type { DuplicateGroup } from "../types";
import {
  folderBadgeClass,
  formatBytes,
  formatDate,
  formatVideoDuration,
} from "../utils/format";
import { PhotoThumb } from "./PhotoThumb";

interface CompareGridModalProps {
  group: DuplicateGroup | null;
  markedIds: Set<string>;
  onToggleFile: (fileId: string, group: DuplicateGroup) => void;
  onKeepOnlyFile: (fileId: string, group: DuplicateGroup) => void;
  onRevealFile: (path: string) => void;
  onIgnoreGroup: (group: DuplicateGroup) => void;
  onClose: () => void;
}

export function CompareGridModal({
  group,
  markedIds,
  onToggleFile,
  onKeepOnlyFile,
  onRevealFile,
  onIgnoreGroup,
  onClose,
}: CompareGridModalProps) {
  if (!group) return null;

  const maxSize = Math.max(...group.files.map((f) => f.size));
  const markedCount = group.files.filter((f) => markedIds.has(f.id)).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Comparar todas las copias en cuadrícula"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-6xl flex-col rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#141417]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-100 px-6 py-4 dark:border-zinc-800">
          <div>
            <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-100">
              Comparar {group.files.length} copias lado a lado
            </h2>
            <p className="mt-0.5 text-xs text-stone-500 dark:text-zinc-400">
              Verifica visualmente que todas sean el mismo archivo. Si alguna no
              lo es, déjala en «Conservar» o ignora el grupo entero.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onIgnoreGroup(group);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 transition hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <EyeOff className="h-3.5 w-3.5 text-amber-500" />
              No son duplicados (ignorar grupo)
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Grid of all copies */}
        <div className="grid flex-1 grid-cols-1 gap-4 overflow-y-auto p-6 sm:grid-cols-2 lg:grid-cols-3">
          {group.files.map((file, idx) => {
            const isMarked = markedIds.has(file.id);
            const durText = formatVideoDuration(file.durationMs);
            const isLargest =
              group.files.length > 1 &&
              file.size === maxSize &&
              group.matchKind !== "exact";

            return (
              <div
                key={file.id}
                className={`flex flex-col overflow-hidden rounded-xl border transition ${
                  isMarked
                    ? "border-rose-300 bg-rose-50/40 dark:border-rose-500/40 dark:bg-rose-500/10"
                    : "border-emerald-300/80 bg-emerald-50/20 dark:border-emerald-500/30 dark:bg-[#1B1B1F]"
                }`}
              >
                <div className="relative aspect-[4/3] w-full bg-stone-100 dark:bg-[#0D0D0F]">
                  <PhotoThumb
                    path={file.path}
                    shortHash={group.shortHash}
                    extension={file.extension}
                    maxDim={520}
                    className="h-full w-full object-contain"
                    alt={file.fileName}
                  />
                  <span className="absolute left-2 top-2 rounded bg-zinc-950/80 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-100 tabular-nums">
                    #{idx + 1}
                  </span>
                  {file.mediaType === "video" && (
                    <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded bg-black/80 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 tabular-nums">
                      <Play className="h-2.5 w-2.5 fill-current" />
                      {durText || "VÍDEO"}
                    </span>
                  )}
                  {isLargest && (
                    <span className="absolute right-2 top-2 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-950">
                      Mayor peso
                    </span>
                  )}
                </div>

                <div className="flex flex-1 flex-col justify-between p-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${folderBadgeClass(file.topFolder)}`}
                      >
                        <Folder className="h-3 w-3" />
                        {file.topFolder}
                      </span>
                      <button
                        type="button"
                        onClick={() => onRevealFile(file.path)}
                        title="Abrir archivo original"
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-stone-500 transition hover:bg-stone-200/60 hover:text-stone-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Ver
                      </button>
                    </div>
                    <p className="mt-1.5 truncate text-xs font-semibold text-stone-900 dark:text-zinc-100">
                      {file.fileName}
                    </p>
                    <p className="mt-0.5 truncate font-mono-path text-[10px] text-stone-500 dark:text-zinc-400">
                      {file.parentFolder}/
                    </p>
                    <p className="mt-1 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                      <strong className="text-stone-800 dark:text-zinc-200">
                        {formatBytes(file.size)}
                      </strong>
                      {durText && ` · ${durText}`}
                      {file.width && file.height && ` · ${file.width}×${file.height}`}
                      {` · ${formatDate(file.modifiedMs)}`}
                    </p>
                  </div>

                  <div className="mt-3 flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onKeepOnlyFile(file.id, group)}
                      className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1.5 text-[11px] font-medium transition ${
                        !isMarked && markedCount === group.files.length - 1
                          ? "border-emerald-600 bg-emerald-600 text-white"
                          : "border-stone-200 bg-white text-stone-700 hover:border-emerald-400 hover:bg-emerald-50 dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-200 dark:hover:bg-emerald-500/15"
                      }`}
                    >
                      <Check className="h-3.5 w-3.5" />
                      Solo esta
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleFile(file.id, group)}
                      className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                        isMarked
                          ? "border-rose-600 bg-rose-600 text-white"
                          : "border-stone-200 bg-white text-stone-600 hover:border-rose-400 hover:bg-rose-50 dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-300 dark:hover:bg-rose-500/15"
                      }`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      {isMarked ? "Cuarentena" : "Descartar"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

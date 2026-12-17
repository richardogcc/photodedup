import {
  AlertTriangle,
  Check,
  ExternalLink,
  Folder,
  Hash,
  Trash2,
} from "lucide-react";
import type { DuplicateGroup } from "../types";
import { folderBadgeClass, formatBytes, formatDate } from "../utils/format";
import { PhotoThumb } from "./PhotoThumb";

interface GroupInspectorProps {
  group: DuplicateGroup | null;
  markedIds: Set<string>;
  onToggleFile: (fileId: string, group: DuplicateGroup) => void;
  onKeepOnlyFile: (fileId: string, group: DuplicateGroup) => void;
  onRevealFile: (path: string) => void;
}

export function GroupInspector({
  group,
  markedIds,
  onToggleFile,
  onKeepOnlyFile,
  onRevealFile,
}: GroupInspectorProps) {
  if (!group) {
    return (
      <aside className="flex w-[420px] shrink-0 flex-col items-center justify-center border-l border-stone-200/90 bg-white p-8 text-center dark:border-zinc-800/90 dark:bg-[#141417]">
        <p className="text-sm font-medium text-stone-700 dark:text-zinc-200">
          Selecciona un grupo de duplicados
        </p>
        <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
          Aquí verás la vista previa ampliada y todas las carpetas padre donde
          existe esta misma foto.
        </p>
      </aside>
    );
  }

  const firstFile = group.files[0];
  const markedCount = group.files.filter((f) => markedIds.has(f.id)).length;
  const allMarked = markedCount === group.files.length;
  const maxSize = Math.max(...group.files.map((f) => f.size));

  const matchBadge =
    group.matchKind === "exact"
      ? "Copias idénticas (100%)"
      : group.matchKind === "visual"
      ? `Coincidencia visual (${group.similarityPct ?? 95}%)`
      : "Mismo nombre base";

  return (
    <aside className="flex w-[420px] shrink-0 flex-col border-l border-stone-200/90 bg-white dark:border-zinc-800/90 dark:bg-[#141417]">
      {/* Preview Image */}
      <div className="border-b border-stone-100 p-4 dark:border-zinc-800/80">
        <div className="relative flex aspect-[16/11] w-full items-center justify-center overflow-hidden rounded-xl border border-stone-200/80 bg-stone-100 dark:border-zinc-800 dark:bg-[#0D0D0F]">
          <PhotoThumb
            path={firstFile.path}
            shortHash={group.shortHash}
            extension={firstFile.extension}
            maxDim={900}
            className="h-full w-full object-contain bg-stone-900/5 dark:bg-black/30"
            alt={firstFile.fileName}
          />
          <span className="absolute left-2.5 top-2.5 rounded-md bg-zinc-950/80 px-2 py-0.5 text-[11px] font-medium text-zinc-100 backdrop-blur-xs">
            {group.files.length} copias · {matchBadge}
          </span>
        </div>

        {/* Metadata Strip */}
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-2.5 text-center dark:bg-[#1B1B1F]">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
              Mayor peso
            </p>
            <p className="mt-0.5 text-xs font-semibold text-stone-900 dark:text-zinc-100 tabular-nums">
              {formatBytes(group.size)}
            </p>
          </div>
          <div className="border-x border-stone-200/80 dark:border-zinc-800">
            <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
              Resolución
            </p>
            <p className="mt-0.5 text-xs font-semibold text-stone-900 dark:text-zinc-100 tabular-nums">
              {firstFile.width && firstFile.height
                ? `${firstFile.width}×${firstFile.height}`
                : firstFile.extension.toUpperCase()}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
              ID Grupo
            </p>
            <p
              className="mt-0.5 flex items-center justify-center gap-0.5 font-mono-path text-[11px] font-medium text-stone-700 dark:text-zinc-300"
              title={group.hash}
            >
              <Hash className="h-3 w-3 text-stone-400 dark:text-zinc-500" />
              {group.shortHash.slice(0, 8)}
            </p>
          </div>
        </div>

        {allMarked && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/15 dark:text-rose-200">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <span>
              Has marcado <strong>todas las copias</strong> de esta foto. Deja al
              menos una en «Conservar» para no perderla.
            </span>
          </div>
        )}
      </div>

      {/* Copies List */}
      <div className="flex-1 overflow-y-auto p-4">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500 dark:text-zinc-400">
            Ubicaciones encontradas
          </h3>
          <span className="text-[11px] text-stone-400 dark:text-zinc-500">
            Elige qué versión conservar
          </span>
        </div>

        <div className="space-y-2.5">
          {group.files.map((file) => {
            const isMarked = markedIds.has(file.id);
            const isLargest = group.files.length > 1 && file.size === maxSize && group.matchKind !== "exact";
            return (
              <div
                key={file.id}
                className={`rounded-xl border p-3 transition ${
                  isMarked
                    ? "border-rose-200 bg-rose-50/40 dark:border-rose-500/30 dark:bg-rose-500/10"
                    : "border-emerald-200/80 bg-emerald-50/25 dark:border-emerald-500/25 dark:bg-emerald-500/[0.06]"
                }`}
              >
                {/* Top Folder & Reveal */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className={`inline-flex items-center gap-1 truncate rounded-md border px-2 py-0.5 text-[11px] font-semibold ${folderBadgeClass(file.topFolder)}`}
                    >
                      <Folder className="h-3 w-3 shrink-0" />
                      <span className="truncate">{file.topFolder}</span>
                    </span>
                    {isLargest && (
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                        Mayor peso
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => onRevealFile(file.path)}
                    title="Mostrar archivo en Finder / Explorador"
                    className="inline-flex shrink-0 items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-stone-500 transition hover:bg-stone-200/60 hover:text-stone-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Ver
                  </button>
                </div>

                {/* File Name & Exact Parent Path */}
                <p className="mt-2 truncate text-xs font-semibold text-stone-900 dark:text-zinc-100">
                  {file.fileName}
                </p>
                <p
                  className="mt-0.5 break-all font-mono-path text-[11px] leading-snug text-stone-500 dark:text-zinc-400"
                  title={file.relativePath}
                >
                  {file.parentFolder}/
                </p>

                {/* Per-copy size, resolution, date */}
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                  <span className="font-medium text-stone-700 dark:text-zinc-200">
                    {formatBytes(file.size)}
                  </span>
                  {file.width && file.height && (
                    <>
                      <span>·</span>
                      <span>
                        {file.width}×{file.height}
                      </span>
                    </>
                  )}
                  <span>·</span>
                  <span className="uppercase">{file.extension}</span>
                  <span>·</span>
                  <span>{formatDate(file.modifiedMs)}</span>
                </div>

                {/* Decision Buttons */}
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onKeepOnlyFile(file.id, group)}
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      !isMarked && markedCount === group.files.length - 1
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-2xs"
                        : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:border-emerald-500/40 dark:hover:bg-emerald-500/15 dark:hover:text-emerald-300"
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    Quedarme esta
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleFile(file.id, group)}
                    className={`inline-flex items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      isMarked
                        ? "border-rose-600 bg-rose-600 text-white shadow-2xs"
                        : "border-stone-200 bg-white text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:hover:border-rose-500/40 dark:hover:bg-rose-500/15 dark:hover:text-rose-300"
                    }`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {isMarked ? "En cuarentena" : "Descartar"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </aside>
  );
}

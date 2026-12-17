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
      <aside className="flex w-[420px] shrink-0 flex-col items-center justify-center border-l border-stone-200/90 bg-white p-8 text-center">
        <p className="text-sm font-medium text-stone-700">
          Selecciona un grupo de duplicados
        </p>
        <p className="mt-1 text-xs text-stone-500">
          Aquí verás la vista previa ampliada y todas las carpetas padre donde
          existe esta misma foto.
        </p>
      </aside>
    );
  }

  const firstFile = group.files[0];
  const markedCount = group.files.filter((f) => markedIds.has(f.id)).length;
  const allMarked = markedCount === group.files.length;

  return (
    <aside className="flex w-[420px] shrink-0 flex-col border-l border-stone-200/90 bg-white">
      {/* Preview Image */}
      <div className="border-b border-stone-100 p-4">
        <div className="relative flex aspect-[16/11] w-full items-center justify-center overflow-hidden rounded-xl border border-stone-200/80 bg-stone-100">
          <PhotoThumb
            path={firstFile.path}
            shortHash={group.shortHash}
            extension={firstFile.extension}
            maxDim={900}
            className="h-full w-full object-contain bg-stone-900/5"
            alt={firstFile.fileName}
          />
          <span className="absolute left-2.5 top-2.5 rounded-md bg-stone-900/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
            {group.files.length} copias idénticas
          </span>
        </div>

        {/* Metadata Strip */}
        <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-stone-50 p-2.5 text-center">
          <div>
            <p className="text-[10px] uppercase tracking-wider text-stone-400">
              Tamaño
            </p>
            <p className="mt-0.5 text-xs font-semibold text-stone-900 tabular-nums">
              {formatBytes(group.size)}
            </p>
          </div>
          <div className="border-x border-stone-200/80">
            <p className="text-[10px] uppercase tracking-wider text-stone-400">
              Resolución
            </p>
            <p className="mt-0.5 text-xs font-semibold text-stone-900 tabular-nums">
              {firstFile.width && firstFile.height
                ? `${firstFile.width}×${firstFile.height}`
                : firstFile.extension.toUpperCase()}
            </p>
          </div>
          <div>
            <p className="text-[10px] uppercase tracking-wider text-stone-400">
              BLAKE3
            </p>
            <p
              className="mt-0.5 flex items-center justify-center gap-0.5 font-mono-path text-[11px] font-medium text-stone-700"
              title={group.hash}
            >
              <Hash className="h-3 w-3 text-stone-400" />
              {group.shortHash.slice(0, 8)}
            </p>
          </div>
        </div>

        {allMarked && (
          <div className="mt-3 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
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
          <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-500">
            Ubicaciones encontradas
          </h3>
          <span className="text-[11px] text-stone-400">
            Haz clic para elegir versión
          </span>
        </div>

        <div className="space-y-2.5">
          {group.files.map((file) => {
            const isMarked = markedIds.has(file.id);
            return (
              <div
                key={file.id}
                className={`rounded-xl border p-3 transition ${
                  isMarked
                    ? "border-rose-200 bg-rose-50/40"
                    : "border-emerald-200/80 bg-emerald-50/25"
                }`}
              >
                {/* Top Folder & Reveal */}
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
                    title="Mostrar archivo en Finder / Explorador"
                    className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] text-stone-500 transition hover:bg-stone-200/60 hover:text-stone-900"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Ver archivo
                  </button>
                </div>

                {/* File Name & Exact Parent Path */}
                <p className="mt-2 truncate text-xs font-semibold text-stone-900">
                  {file.fileName}
                </p>
                <p
                  className="mt-0.5 break-all font-mono-path text-[11px] leading-snug text-stone-500"
                  title={file.relativePath}
                >
                  {file.parentFolder}/
                </p>
                <p className="mt-1 text-[11px] text-stone-400">
                  Modificada: {formatDate(file.modifiedMs)}
                </p>

                {/* Decision Buttons */}
                <div className="mt-2.5 flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onKeepOnlyFile(file.id, group)}
                    className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition ${
                      !isMarked && markedCount === group.files.length - 1
                        ? "border-emerald-600 bg-emerald-600 text-white shadow-2xs"
                        : "border-stone-200 bg-white text-stone-700 hover:border-emerald-300 hover:bg-emerald-50 hover:text-emerald-800"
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
                        : "border-stone-200 bg-white text-stone-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700"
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

import { useEffect, useState } from "react";
import {
  ChevronRight,
  CornerLeftUp,
  Folder,
  FolderCheck,
  Loader2,
  X,
} from "lucide-react";
import { browseServerDirs, type ServerBrowseResult } from "../api/backend";

interface ServerFolderModalProps {
  open: boolean;
  initialPath?: string;
  onSelect: (path: string) => void;
  onClose: () => void;
}

export function ServerFolderModal({
  open,
  initialPath,
  onSelect,
  onClose,
}: ServerFolderModalProps) {
  const [data, setData] = useState<ServerBrowseResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDir = async (path?: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await browseServerDirs(path);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) {
      void loadDir(initialPath);
    }
  }, [open, initialPath]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Seleccionar carpeta en el NAS"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[78vh] w-full max-w-lg flex-col rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#141417]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-5 py-4 dark:border-zinc-800">
          <div>
            <h2 className="text-sm font-semibold text-stone-900 dark:text-zinc-100">
              Explorar carpetas del NAS
            </h2>
            <p className="mt-0.5 font-mono-path text-[11px] text-stone-500 dark:text-zinc-400">
              {data?.current ?? initialPath ?? "/photos"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Directory List */}
        <div className="flex-1 overflow-y-auto p-3 space-y-1">
          {loading && (
            <div className="flex h-36 items-center justify-center gap-2 text-xs text-stone-500 dark:text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin text-amber-500" />
              Leyendo carpetas...
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
              {error}
            </div>
          )}

          {!loading && data && (
            <>
              {data.parent && (
                <button
                  type="button"
                  onClick={() => loadDir(data.parent ?? undefined)}
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-600 transition hover:bg-stone-100 dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  <CornerLeftUp className="h-4 w-4 text-stone-400 dark:text-zinc-500" />
                  Subir un nivel
                </button>
              )}

              {data.dirs.length === 0 ? (
                <p className="py-8 text-center text-xs text-stone-500 dark:text-zinc-400">
                  No hay subcarpetas dentro de este directorio.
                </p>
              ) : (
                data.dirs.map((dir) => (
                  <button
                    key={dir.path}
                    type="button"
                    onClick={() => loadDir(dir.path)}
                    className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-2 text-left text-xs font-medium text-stone-800 transition hover:bg-stone-100 dark:text-zinc-200 dark:hover:bg-[#1B1B1F]"
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                      <span className="truncate">{dir.name}</span>
                    </span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-stone-400 dark:text-zinc-500" />
                  </button>
                ))
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-stone-100 px-5 py-3.5 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-stone-200 bg-white px-3.5 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Cancelar
          </button>
          <button
            id="btn-select-nas-folder"
            type="button"
            disabled={!data || loading}
            onClick={() => data && onSelect(data.current)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 disabled:opacity-50 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
          >
            <FolderCheck className="h-3.5 w-3.5" />
            Escanear esta carpeta
          </button>
        </div>
      </div>
    </div>
  );
}

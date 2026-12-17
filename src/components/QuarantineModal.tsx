import { useState } from "react";
import {
  AlertTriangle,
  ArchiveRestore,
  ExternalLink,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { QuarantineBatch } from "../types";
import { formatBytes, formatIsoDate } from "../utils/format";

interface ConfirmQuarantineModalProps {
  open: boolean;
  rootDir: string;
  selectedCount: number;
  selectedBytes: number;
  folderBreakdown: Array<{ folder: string; count: number; bytes: number }>;
  busy: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function ConfirmQuarantineModal({
  open,
  rootDir,
  selectedCount,
  selectedBytes,
  folderBreakdown,
  busy,
  onConfirm,
  onClose,
}: ConfirmQuarantineModalProps) {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Confirmar cuarentena"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="w-full max-w-lg rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#141417]">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-100">
                Mover {selectedCount} archivo{selectedCount === 1 ? "" : "s"} a
                cuarentena
              </h2>
              <p className="text-xs text-stone-500 dark:text-zinc-400">
                Se liberarán{" "}
                <strong className="text-stone-800 dark:text-zinc-200">
                  {formatBytes(selectedBytes)}
                </strong>{" "}
                de tus carpetas activas (reversible en 1 clic).
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Breakdown by folder */}
        <div className="mt-4 max-h-48 overflow-y-auto rounded-xl border border-stone-200/80 bg-stone-50/70 p-3 dark:border-zinc-800 dark:bg-[#1B1B1F]">
          <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-stone-400 dark:text-zinc-500">
            Resumen por carpeta origen
          </p>
          <div className="space-y-1.5">
            {folderBreakdown.map((item) => (
              <div
                key={item.folder}
                className="flex items-center justify-between text-xs"
              >
                <span className="truncate font-medium text-stone-800 dark:text-zinc-200">
                  {item.folder}
                </span>
                <span className="shrink-0 text-stone-500 dark:text-zinc-400 tabular-nums">
                  {item.count} archivo{item.count === 1 ? "" : "s"} ·{" "}
                  {formatBytes(item.bytes)}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="mt-3 rounded-lg bg-emerald-50/70 px-3 py-2 text-[11px] leading-relaxed text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-300">
          Los archivos <strong>no se borrarán</strong> todavía: se moverán
          manteniendo su estructura a{" "}
          <code className="font-mono-path font-medium">
            {rootDir}/_photodedup_quarantine/
          </code>{" "}
          para que puedas restaurarlos cuando quieras.
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            Cancelar
          </button>
          <button
            id="btn-confirm-quarantine"
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-stone-800 disabled:opacity-60 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
          >
            {busy ? "Moviendo archivos..." : "Mover a cuarentena"}
          </button>
        </div>
      </div>
    </div>
  );
}

interface QuarantineHistoryModalProps {
  open: boolean;
  batches: QuarantineBatch[];
  busyBatchId: string | null;
  onRestore: (batch: QuarantineBatch) => void;
  onDeletePermanent: (batch: QuarantineBatch) => void;
  onReveal: (path: string) => void;
  onClose: () => void;
}

export function QuarantineHistoryModal({
  open,
  batches,
  busyBatchId,
  onRestore,
  onDeletePermanent,
  onReveal,
  onClose,
}: QuarantineHistoryModalProps) {
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Historial de cuarentena"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#141417]">
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <ArchiveRestore className="h-5 w-5 text-amber-500" />
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-100">
                Historial de cuarentena
              </h2>
              <p className="text-xs text-stone-500 dark:text-zinc-400">
                Restaura cualquier lote a sus carpetas originales o vacíalo cuando
                hayas verificado Ugreen Photos.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-3">
          {batches.length === 0 ? (
            <div className="rounded-xl border border-dashed border-stone-200 bg-stone-50/70 p-8 text-center dark:border-zinc-800 dark:bg-[#1B1B1F]/60">
              <p className="text-sm font-medium text-stone-700 dark:text-zinc-200">
                La cuarentena está vacía
              </p>
              <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
                Cuando muevas duplicados a cuarentena aparecerán aquí con opción de
                deshacer.
              </p>
            </div>
          ) : (
            batches.map((batch) => {
              const isBusy = busyBatchId === batch.batchId;
              const isConfirmingDelete = confirmDeleteId === batch.batchId;
              return (
                <div
                  key={batch.batchId}
                  className="rounded-xl border border-stone-200 bg-stone-50/40 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs font-semibold text-stone-900 dark:text-zinc-100">
                        {formatIsoDate(batch.createdAt)}
                      </p>
                      <p className="mt-0.5 text-xs text-stone-600 dark:text-zinc-300 tabular-nums">
                        {batch.fileCount} archivo{batch.fileCount === 1 ? "" : "s"} ·{" "}
                        <strong>{formatBytes(batch.totalBytes)}</strong>
                      </p>
                      <p className="mt-1 font-mono-path text-[11px] text-stone-400 dark:text-zinc-500">
                        {batch.batchId}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onReveal(batch.quarantineDir)}
                        className="inline-flex items-center gap-1 rounded-lg border border-stone-200 bg-white px-2.5 py-1.5 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#141417] dark:text-zinc-200 dark:hover:bg-zinc-800"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Abrir
                      </button>

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onRestore(batch)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:opacity-50 dark:border-emerald-500/30 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {isBusy ? "Restaurando..." : "Restaurar todo"}
                      </button>

                      {isConfirmingDelete ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            setConfirmDeleteId(null);
                            onDeletePermanent(batch);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
                        >
                          <AlertTriangle className="h-3.5 w-3.5" />
                          Confirmar borrado definitivo
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(batch.batchId)}
                          className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 dark:border-rose-500/30 dark:bg-[#141417] dark:text-rose-400 dark:hover:bg-rose-500/15"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          Vaciar
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

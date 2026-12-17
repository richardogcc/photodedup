import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  HardDrive,
  Sparkles,
  X,
} from "lucide-react";
import {
  cancelActiveScan,
  deleteQuarantineBatch,
  listQuarantineBatches,
  pickFolderDialog,
  quarantineFiles,
  restoreQuarantineBatch,
  revealInFolder,
  startScan,
} from "./api/backend";
import { EmptyWelcome } from "./components/EmptyWelcome";
import { FolderPrioritySidebar } from "./components/FolderPrioritySidebar";
import { GroupInspector } from "./components/GroupInspector";
import { GroupList } from "./components/GroupList";
import {
  ConfirmQuarantineModal,
  QuarantineHistoryModal,
} from "./components/QuarantineModal";
import { ScanProgressView } from "./components/ScanProgressView";
import { TopBar } from "./components/TopBar";
import type {
  DuplicateGroup,
  FolderPair,
  FolderScope,
  GroupFilter,
  GroupSort,
  QuarantineBatch,
  QuarantineRequestItem,
  ScanProgress,
  ScanResult,
} from "./types";
import { formatBytes, formatDuration } from "./utils/format";
import {
  computeFolderPairs,
  computeSelectionStats,
  selectByFolderPriority,
  selectByQuickRule,
  selectDiscardFolder,
  selectKeepFolder,
} from "./utils/selectionEngine";

interface ToastMessage {
  kind: "success" | "error";
  text: string;
}

export default function App() {
  const [rootDir, setRootDir] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  // Selection & Priority State
  const [folderScope, setFolderScope] = useState<FolderScope>("top");
  const [topPriorityOrder, setTopPriorityOrder] = useState<string[]>([]);
  const [parentPriorityOrder, setParentPriorityOrder] = useState<string[]>([]);
  const [markedIds, setMarkedIds] = useState<Set<string>>(new Set());

  // Filtering & View State
  const [selectedGroupHash, setSelectedGroupHash] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [sortBy, setSortBy] = useState<GroupSort>("reclaimable");
  const [filterBy, setFilterBy] = useState<GroupFilter>("all");
  const [activeFolderFilter, setActiveFolderFilter] = useState<string | null>(null);
  const [activePairFilter, setActivePairFilter] = useState<FolderPair | null>(null);

  // Quarantine State
  const [quarantineBatches, setQuarantineBatches] = useState<QuarantineBatch[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [quarantineBusy, setQuarantineBusy] = useState(false);
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const showToast = useCallback((kind: "success" | "error", text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const refreshBatches = useCallback(async (dir: string) => {
    try {
      const batches = await listQuarantineBatches(dir);
      setQuarantineBatches(batches);
    } catch {
      setQuarantineBatches([]);
    }
  }, []);

  const runScan = useCallback(
    async (dir: string) => {
      setRootDir(dir);
      setScanning(true);
      setProgress(null);
      setMarkedIds(new Set());
      setActiveFolderFilter(null);
      setActivePairFilter(null);
      setSearchQuery("");

      try {
        const res = await startScan(dir, (p) => setProgress(p));
        if (res.cancelled) {
          showToast("error", "Escaneo detenido por el usuario.");
          setScanning(false);
          return;
        }
        setScanResult(res);
        setTopPriorityOrder(res.topFolders.map((f) => f.folder));
        setParentPriorityOrder(res.parentFolders.map((f) => f.folder));
        setSelectedGroupHash(res.duplicateGroups[0]?.hash ?? null);
        await refreshBatches(dir);
      } catch (err) {
        showToast(
          "error",
          err instanceof Error ? err.message : String(err)
        );
      } finally {
        setScanning(false);
      }
    },
    [refreshBatches, showToast]
  );

  const handlePickFolder = async () => {
    const dir = await pickFolderDialog();
    if (dir) {
      await runScan(dir);
    }
  };

  const handleCancelScan = async () => {
    await cancelActiveScan();
  };

  // Ordered folder summaries according to active scope
  const orderedFolders = useMemo(() => {
    if (!scanResult) return [];
    const source =
      folderScope === "top" ? scanResult.topFolders : scanResult.parentFolders;
    const order = folderScope === "top" ? topPriorityOrder : parentPriorityOrder;
    const map = new Map(source.map((f) => [f.folder, f]));
    const ordered = order
      .map((name) => map.get(name))
      .filter((v): v is NonNullable<typeof v> => Boolean(v));
    for (const item of source) {
      if (!order.includes(item.folder)) {
        ordered.push(item);
      }
    }
    return ordered;
  }, [scanResult, folderScope, topPriorityOrder, parentPriorityOrder]);

  const folderPairs = useMemo(
    () => computeFolderPairs(scanResult?.duplicateGroups ?? []),
    [scanResult]
  );

  const selectionStats = useMemo(
    () => computeSelectionStats(scanResult?.duplicateGroups ?? [], markedIds),
    [scanResult, markedIds]
  );

  const filteredGroups = useMemo(() => {
    const groups = scanResult?.duplicateGroups ?? [];
    const q = searchQuery.trim().toLowerCase();

    const filtered = groups.filter((group) => {
      if (activeFolderFilter) {
        const matchesFolder = group.files.some((f) =>
          folderScope === "top"
            ? f.topFolder === activeFolderFilter
            : f.parentFolder === activeFolderFilter
        );
        if (!matchesFolder) return false;
      }

      if (activePairFilter) {
        if (activePairFilter.folderA === activePairFilter.folderB) {
          const allSame = group.files.every(
            (f) => f.topFolder === activePairFilter.folderA
          );
          if (!allSame) return false;
        } else {
          const hasA = group.files.some(
            (f) => f.topFolder === activePairFilter.folderA
          );
          const hasB = group.files.some(
            (f) => f.topFolder === activePairFilter.folderB
          );
          if (!hasA || !hasB) return false;
        }
      }

      if (filterBy === "selected") {
        if (!group.files.some((f) => markedIds.has(f.id))) return false;
      } else if (filterBy === "undecided") {
        if (group.files.some((f) => markedIds.has(f.id))) return false;
      }

      if (q) {
        const matchesQuery = group.files.some(
          (f) =>
            f.fileName.toLowerCase().includes(q) ||
            f.relativePath.toLowerCase().includes(q)
        );
        if (!matchesQuery) return false;
      }

      return true;
    });

    return [...filtered].sort((a, b) => {
      if (sortBy === "copies") {
        return b.files.length - a.files.length || b.reclaimableBytes - a.reclaimableBytes;
      }
      if (sortBy === "name") {
        return (a.files[0]?.fileName ?? "").localeCompare(
          b.files[0]?.fileName ?? "",
          "es"
        );
      }
      return b.reclaimableBytes - a.reclaimableBytes || b.files.length - a.files.length;
    });
  }, [
    scanResult,
    searchQuery,
    sortBy,
    filterBy,
    activeFolderFilter,
    activePairFilter,
    folderScope,
    markedIds,
  ]);

  const activeGroup = useMemo(() => {
    if (!scanResult) return null;
    const found = scanResult.duplicateGroups.find(
      (g) => g.hash === selectedGroupHash
    );
    return found ?? filteredGroups[0] ?? null;
  }, [scanResult, selectedGroupHash, filteredGroups]);

  // Handlers for folder priority & mass selection
  const handleMoveFolder = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    const list = orderedFolders.map((f) => f.folder);
    if (target < 0 || target >= list.length) return;
    [list[index], list[target]] = [list[target], list[index]];
    if (folderScope === "top") {
      setTopPriorityOrder(list);
    } else {
      setParentPriorityOrder(list);
    }
  };

  const handleApplyPriorityAll = () => {
    if (!scanResult) return;
    const order = orderedFolders.map((f) => f.folder);
    const next = selectByFolderPriority(
      scanResult.duplicateGroups,
      order,
      folderScope
    );
    setMarkedIds(next);
    showToast(
      "success",
      `Prioridad aplicada: ${next.size} copias marcadas para cuarentena.`
    );
  };

  const handleKeepFolder = (folder: string) => {
    if (!scanResult) return;
    const next = selectKeepFolder(
      scanResult.duplicateGroups,
      markedIds,
      folder,
      folderScope
    );
    setMarkedIds(next);
    showToast("success", `Se conservarán las copias de «${folder}».`);
  };

  const handleDiscardFolder = (folder: string) => {
    if (!scanResult) return;
    const next = selectDiscardFolder(
      scanResult.duplicateGroups,
      markedIds,
      folder,
      folderScope
    );
    setMarkedIds(next);
    showToast(
      "success",
      `Copias duplicadas de «${folder}» marcadas para cuarentena.`
    );
  };

  const handleQuickRule = (rule: "oldest" | "newest" | "shortest_path") => {
    if (!scanResult) return;
    const next = selectByQuickRule(scanResult.duplicateGroups, rule);
    setMarkedIds(next);
    const label =
      rule === "oldest"
        ? "la versión más antigua"
        : rule === "newest"
        ? "la versión más reciente"
        : "la ruta más corta";
    showToast("success", `Regla aplicada: conservando ${label}.`);
  };

  const handleToggleFile = (fileId: string, _group: DuplicateGroup) => {
    setMarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        next.add(fileId);
      }
      return next;
    });
  };

  const handleKeepOnlyFile = (fileId: string, group: DuplicateGroup) => {
    setMarkedIds((prev) => {
      const next = new Set(prev);
      for (const f of group.files) {
        if (f.id === fileId) {
          next.delete(f.id);
        } else {
          next.add(f.id);
        }
      }
      return next;
    });
  };

  // Folder breakdown for confirm modal
  const selectedBreakdown = useMemo(() => {
    if (!scanResult) return [];
    const map = new Map<string, { count: number; bytes: number }>();
    for (const g of scanResult.duplicateGroups) {
      for (const f of g.files) {
        if (!markedIds.has(f.id)) continue;
        const curr = map.get(f.topFolder) ?? { count: 0, bytes: 0 };
        curr.count += 1;
        curr.bytes += f.size;
        map.set(f.topFolder, curr);
      }
    }
    return Array.from(map.entries())
      .map(([folder, v]) => ({ folder, ...v }))
      .sort((a, b) => b.count - a.count);
  }, [scanResult, markedIds]);

  const handleConfirmQuarantine = async () => {
    if (!rootDir || !scanResult) return;
    const items: QuarantineRequestItem[] = [];
    for (const g of scanResult.duplicateGroups) {
      for (const f of g.files) {
        if (markedIds.has(f.id)) {
          items.push({
            path: f.path,
            relativePath: f.relativePath,
            size: f.size,
            hash: g.hash,
          });
        }
      }
    }
    if (items.length === 0) return;

    setQuarantineBusy(true);
    try {
      const res = await quarantineFiles(rootDir, items);
      setConfirmOpen(false);
      showToast(
        "success",
        `${res.batch.fileCount} fotos movidas a cuarentena (${formatBytes(res.batch.totalBytes)} liberados).`
      );
      await runScan(rootDir);
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setQuarantineBusy(false);
    }
  };

  const handleRestoreBatch = async (batch: QuarantineBatch) => {
    setBusyBatchId(batch.batchId);
    try {
      const res = await restoreQuarantineBatch(batch.quarantineDir);
      showToast(
        "success",
        `Restauradas ${res.restoredCount} foto${res.restoredCount === 1 ? "" : "s"} a sus carpetas originales.`
      );
      if (rootDir) {
        await refreshBatches(rootDir);
        await runScan(rootDir);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyBatchId(null);
    }
  };

  const handleDeleteBatch = async (batch: QuarantineBatch) => {
    setBusyBatchId(batch.batchId);
    try {
      await deleteQuarantineBatch(batch.quarantineDir);
      showToast("success", "Lote eliminado definitivamente.");
      if (rootDir) {
        await refreshBatches(rootDir);
      }
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    } finally {
      setBusyBatchId(null);
    }
  };

  const hasUnsafeSelection = selectionStats.unsafeGroupHashes.size > 0;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F5F2] text-stone-900">
      <TopBar
        rootDir={rootDir}
        scanning={scanning}
        quarantineCount={quarantineBatches.length}
        onPickFolder={handlePickFolder}
        onRescan={() => rootDir && runScan(rootDir)}
        onCancelScan={handleCancelScan}
        onOpenQuarantineHistory={() => setHistoryOpen(true)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 top-16 z-40 flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
            toast.kind === "success"
              ? "border-emerald-200 bg-white text-stone-800"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {toast.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-stone-400 hover:text-stone-700"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {scanning && rootDir ? (
        <ScanProgressView
          rootDir={rootDir}
          progress={progress}
          onCancel={handleCancelScan}
        />
      ) : !scanResult ? (
        <EmptyWelcome onPickFolder={handlePickFolder} />
      ) : scanResult.duplicateGroups.length === 0 ? (
        <main className="flex flex-1 flex-col items-center justify-center p-8 text-center">
          <div className="max-w-md rounded-2xl border border-stone-200 bg-white p-8 shadow-xs">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-6 w-6" />
            </div>
            <h2 className="mt-4 text-lg font-semibold text-stone-900">
              ¡Biblioteca sin duplicados exactos!
            </h2>
            <p className="mt-1.5 text-xs leading-relaxed text-stone-500">
              Se revisaron{" "}
              <strong>
                {scanResult.totalPhotosScanned.toLocaleString("es-ES")} fotos
              </strong>{" "}
              en {formatDuration(scanResult.durationMs)} y no hay copias repetidas
              en esta carpeta.
            </p>
            <button
              type="button"
              onClick={handlePickFolder}
              className="mt-5 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800"
            >
              Elegir otra carpeta
            </button>
          </div>
        </main>
      ) : (
        <>
          {/* Compact Scan Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-stone-50/90 px-4 py-2 text-xs text-stone-600">
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span>
                <strong className="font-semibold text-stone-900">
                  {scanResult.totalPhotosScanned.toLocaleString("es-ES")}
                </strong>{" "}
                fotos analizadas
              </span>
              <span className="text-stone-300">|</span>
              <span>
                <strong className="font-semibold text-stone-900">
                  {scanResult.duplicateGroups.length.toLocaleString("es-ES")}
                </strong>{" "}
                grupos duplicados ({scanResult.totalDuplicateFiles} archivos)
              </span>
              <span className="text-stone-300">|</span>
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-amber-600" />
                <strong className="font-semibold text-amber-800">
                  {formatBytes(scanResult.totalReclaimableBytes)}
                </strong>{" "}
                recuperables
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-stone-500 tabular-nums">
              <span>
                {scanResult.totalPhotosScanned > 0
                  ? Math.round(
                      (scanResult.skippedUniqueSize /
                        scanResult.totalPhotosScanned) *
                        100
                    )
                  : 0}
                % omitidas sin leer por tamaño único
              </span>
              <span>·</span>
              <span>{formatDuration(scanResult.durationMs)}</span>
            </div>
          </div>

          {/* 3-Panel Studio Workspace */}
          <main className="flex min-h-0 flex-1 overflow-hidden">
            <FolderPrioritySidebar
              scope={folderScope}
              onScopeChange={(s) => {
                setFolderScope(s);
                setActiveFolderFilter(null);
              }}
              orderedFolders={orderedFolders}
              folderPairs={folderPairs}
              activeFolderFilter={activeFolderFilter}
              activePairFilter={activePairFilter}
              onSelectFolderFilter={(f) => {
                setActiveFolderFilter(f);
                setActivePairFilter(null);
              }}
              onSelectPairFilter={(p) => {
                setActivePairFilter(p);
                setActiveFolderFilter(null);
              }}
              onMoveFolder={handleMoveFolder}
              onApplyPriorityAll={handleApplyPriorityAll}
              onKeepFolder={handleKeepFolder}
              onDiscardFolder={handleDiscardFolder}
              onQuickRule={handleQuickRule}
              onClearSelection={() => setMarkedIds(new Set())}
              hasSelection={markedIds.size > 0}
            />

            <GroupList
              groups={filteredGroups}
              totalGroupsCount={scanResult.duplicateGroups.length}
              selectedGroupHash={activeGroup?.hash ?? null}
              markedIds={markedIds}
              unsafeGroupHashes={selectionStats.unsafeGroupHashes}
              searchQuery={searchQuery}
              sortBy={sortBy}
              filterBy={filterBy}
              activeFolderFilter={activeFolderFilter}
              activePairFilter={activePairFilter}
              onSelectGroup={setSelectedGroupHash}
              onSearchChange={setSearchQuery}
              onSortChange={setSortBy}
              onFilterChange={setFilterBy}
              onClearFolderFilters={() => {
                setActiveFolderFilter(null);
                setActivePairFilter(null);
              }}
            />

            <GroupInspector
              group={activeGroup}
              markedIds={markedIds}
              onToggleFile={handleToggleFile}
              onKeepOnlyFile={handleKeepOnlyFile}
              onRevealFile={revealInFolder}
            />
          </main>

          {/* Sticky Bottom Action Bar */}
          <footer className="flex h-14 shrink-0 items-center justify-between gap-4 border-t border-stone-200/90 bg-white px-5 shadow-[0_-2px_10px_rgba(0,0,0,0.03)]">
            <div className="flex items-center gap-3 text-xs">
              {selectionStats.selectedCount === 0 ? (
                <span className="flex items-center gap-2 text-stone-500">
                  <Sparkles className="h-4 w-4 text-amber-600" />
                  Usa el panel izquierdo para aplicar tu prioridad de carpetas en un
                  clic, o marca copias manualmente.
                </span>
              ) : (
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 px-2.5 py-1 font-semibold text-amber-950">
                    {selectionStats.selectedCount} archivo
                    {selectionStats.selectedCount === 1 ? "" : "s"} seleccionado
                    {selectionStats.selectedCount === 1 ? "" : "s"}
                  </span>
                  <span className="text-stone-600">
                    Espacio a liberar:{" "}
                    <strong className="font-semibold text-stone-900">
                      {formatBytes(selectionStats.selectedBytes)}
                    </strong>
                  </span>
                  {hasUnsafeSelection && (
                    <span className="inline-flex items-center gap-1 text-rose-700 font-medium">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      {selectionStats.unsafeGroupHashes.size} grupo
                      {selectionStats.unsafeGroupHashes.size === 1 ? "" : "s"} sin
                      ninguna copia conservada
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {selectionStats.selectedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setMarkedIds(new Set())}
                  className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50"
                >
                  Deseleccionar
                </button>
              )}
              <button
                id="btn-open-quarantine-confirm"
                type="button"
                disabled={selectionStats.selectedCount === 0 || hasUnsafeSelection}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40"
              >
                <Archive className="h-3.5 w-3.5 text-amber-400" />
                Mover a cuarentena ({selectionStats.selectedCount})
              </button>
            </div>
          </footer>
        </>
      )}

      <ConfirmQuarantineModal
        open={confirmOpen}
        rootDir={rootDir ?? ""}
        selectedCount={selectionStats.selectedCount}
        selectedBytes={selectionStats.selectedBytes}
        folderBreakdown={selectedBreakdown}
        busy={quarantineBusy}
        onConfirm={handleConfirmQuarantine}
        onClose={() => setConfirmOpen(false)}
      />

      <QuarantineHistoryModal
        open={historyOpen}
        batches={quarantineBatches}
        busyBatchId={busyBatchId}
        onRestore={handleRestoreBatch}
        onDeletePermanent={handleDeleteBatch}
        onReveal={revealInFolder}
        onClose={() => setHistoryOpen(false)}
      />
    </div>
  );
}

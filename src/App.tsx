import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Eye,
  FileText,
  HardDrive,
  Info,
  Sparkles,
  X,
} from "lucide-react";
import {
  cancelActiveScan,
  clearScanCache,
  deleteQuarantineBatch,
  detectRuntime,
  getRuntimeInfo,
  listQuarantineBatches,
  pickFolderDialog,
  quarantineFiles,
  restoreQuarantineBatch,
  revealInFolder,
  startScan,
  type RuntimeInfo,
} from "./api/backend";
import { CompareGridModal } from "./components/CompareGridModal";
import { EmptyWelcome } from "./components/EmptyWelcome";
import { FolderPrioritySidebar } from "./components/FolderPrioritySidebar";
import { GroupInspector } from "./components/GroupInspector";
import { GroupList } from "./components/GroupList";
import { GuideModal } from "./components/GuideModal";
import {
  ConfirmQuarantineModal,
  QuarantineHistoryModal,
} from "./components/QuarantineModal";
import { ScanProgressView } from "./components/ScanProgressView";
import { ServerFolderModal } from "./components/ServerFolderModal";
import { TopBar } from "./components/TopBar";
import type {
  DuplicateGroup,
  FolderPair,
  FolderScope,
  GroupFilter,
  GroupSort,
  MediaFilter,
  QuarantineBatch,
  QuarantineRequestItem,
  ScanMode,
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
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem("photodedup-theme") !== "light";
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }
    try {
      localStorage.setItem("photodedup-theme", darkMode ? "dark" : "light");
    } catch {
      // ignore storage errors
    }
  }, [darkMode]);

  const [runtimeInfo, setRuntimeInfo] = useState<RuntimeInfo>(() => getRuntimeInfo());
  const [folderModalOpen, setFolderModalOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [compareGridOpen, setCompareGridOpen] = useState(false);
  const [ignoredGroupHashes, setIgnoredGroupHashes] = useState<Set<string>>(new Set());

  const [rootDir, setRootDir] = useState<string | null>(null);
  const [scanMode, setScanMode] = useState<ScanMode>("exact");
  const [mediaFilter, setMediaFilter] = useState<MediaFilter>("photos");
  const [scanning, setScanning] = useState(false);
  const [progress, setProgress] = useState<ScanProgress | null>(null);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);

  useEffect(() => {
    let active = true;
    detectRuntime().then((info) => {
      if (!active) return;
      setRuntimeInfo(info);
      if (info.mode === "server" && info.defaultRoot) {
        setRootDir((prev) => prev ?? info.defaultRoot);
      }
    });
    return () => {
      active = false;
    };
  }, []);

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
    async (
      dir: string,
      modeOverride?: ScanMode,
      mediaOverride?: MediaFilter
    ) => {
      const effectiveMode = modeOverride ?? scanMode;
      const effectiveMedia = mediaOverride ?? mediaFilter;
      setRootDir(dir);
      setScanMode(effectiveMode);
      setMediaFilter(effectiveMedia);
      setScanning(true);
      setProgress(null);
      setMarkedIds(new Set());
      setIgnoredGroupHashes(new Set());
      setActiveFolderFilter(null);
      setActivePairFilter(null);
      setSearchQuery("");

      try {
        const res = await startScan(dir, effectiveMode, effectiveMedia, (p) =>
          setProgress(p)
        );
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
        showToast("error", err instanceof Error ? err.message : String(err));
      } finally {
        setScanning(false);
      }
    },
    [mediaFilter, refreshBatches, scanMode, showToast]
  );

  const handlePickFolder = async () => {
    if (runtimeInfo.mode === "server") {
      setFolderModalOpen(true);
      return;
    }
    const dir = await pickFolderDialog();
    if (dir) {
      await runScan(dir, scanMode, mediaFilter);
    }
  };

  const handleRevealPath = async (path: string, kind: "file" | "dir" = "file") => {
    const result = await revealInFolder(path, kind);
    if (result === "copied") {
      showToast("success", `Ruta copiada: ${path}`);
    }
  };

  const handleModeChange = (nextMode: ScanMode) => {
    setScanMode(nextMode);
    if (rootDir && !scanning) {
      void runScan(rootDir, nextMode, mediaFilter);
    }
  };

  const handleMediaFilterChange = (nextMedia: MediaFilter) => {
    setMediaFilter(nextMedia);
    if (rootDir && !scanning) {
      void runScan(rootDir, scanMode, nextMedia);
    }
  };

  const handleCancelScan = async () => {
    await cancelActiveScan();
  };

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

  const activeGroups = useMemo(() => {
    const groups = scanResult?.duplicateGroups ?? [];
    if (ignoredGroupHashes.size === 0) return groups;
    return groups.filter((g) => !ignoredGroupHashes.has(g.hash));
  }, [scanResult, ignoredGroupHashes]);

  const folderPairs = useMemo(
    () => computeFolderPairs(activeGroups),
    [activeGroups]
  );

  const selectionStats = useMemo(
    () => computeSelectionStats(activeGroups, markedIds),
    [activeGroups, markedIds]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const filtered = activeGroups.filter((group) => {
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

      if (filterBy === "exact_only") {
        const isHighConfidence =
          group.matchKind === "exact" || (group.similarityPct ?? 0) >= 98;
        if (!isHighConfidence) return false;
      } else if (filterBy === "selected") {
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
    activeGroups,
    searchQuery,
    sortBy,
    filterBy,
    activeFolderFilter,
    activePairFilter,
    folderScope,
    markedIds,
  ]);

  const activeGroup = useMemo(() => {
    const found = filteredGroups.find((g) => g.hash === selectedGroupHash);
    return found ?? filteredGroups[0] ?? null;
  }, [selectedGroupHash, filteredGroups]);

  const handleIgnoreGroup = (group: DuplicateGroup) => {
    setIgnoredGroupHashes((prev) => {
      const next = new Set(prev);
      next.add(group.hash);
      return next;
    });
    // Also unmark any files in this ignored group so they are never quarantined
    setMarkedIds((prev) => {
      const next = new Set(prev);
      for (const f of group.files) {
        next.delete(f.id);
      }
      return next;
    });
    const isVideoGroup = group.files[0]?.mediaType === "video";
    showToast(
      "success",
      `Grupo ignorado (${group.files.length} ${isVideoGroup ? "vídeos intactos" : "fotos intactas"}).`
    );
  };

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
      filteredGroups,
      order,
      folderScope
    );
    setMarkedIds(next);
    showToast(
      "success",
      `Prioridad aplicada a ${filteredGroups.length} grupos: ${next.size} copias marcadas.`
    );
  };

  const handleKeepFolder = (folder: string) => {
    if (!scanResult) return;
    const next = selectKeepFolder(
      filteredGroups,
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
      filteredGroups,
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

  const handleQuickRule = (
    rule: "oldest" | "newest" | "shortest_path" | "largest"
  ) => {
    if (!scanResult) return;
    const next = selectByQuickRule(filteredGroups, rule);
    setMarkedIds(next);
    const label =
      rule === "largest"
        ? "la de mayor resolución y tamaño"
        : rule === "oldest"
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
        `${res.batch.fileCount} archivo${res.batch.fileCount === 1 ? "" : "s"} movido${res.batch.fileCount === 1 ? "" : "s"} a cuarentena (${formatBytes(res.batch.totalBytes)} liberados).`
      );
      await runScan(rootDir, scanMode, mediaFilter);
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
        `Restaurado${res.restoredCount === 1 ? "" : "s"} ${res.restoredCount} archivo${res.restoredCount === 1 ? "" : "s"} a sus carpetas originales.`
      );
      if (rootDir) {
        await refreshBatches(rootDir);
        await runScan(rootDir, scanMode, mediaFilter);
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

  const handleClearCache = async () => {
    try {
      const removed = await clearScanCache();
      showToast(
        "success",
        removed > 0
          ? `Caché SQLite vaciada (${removed.toLocaleString("es-ES")} registros eliminados).`
          : "La caché SQLite ya estaba vacía."
      );
    } catch (err) {
      showToast("error", err instanceof Error ? err.message : String(err));
    }
  };

  const hasUnsafeSelection = selectionStats.unsafeGroupHashes.size > 0;
  const diag = scanResult?.diagnostics;
  const mediaNoun =
    (scanResult?.mediaFilter ?? mediaFilter) === "videos"
      ? "vídeos"
      : (scanResult?.mediaFilter ?? mediaFilter) === "all"
      ? "archivos"
      : "fotos";

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-[#F6F5F2] text-stone-900 dark:bg-[#0D0D0F] dark:text-zinc-100">
      <TopBar
        runtimeMode={runtimeInfo.mode}
        rootDir={rootDir}
        scanMode={scanMode}
        onScanModeChange={handleModeChange}
        mediaFilter={mediaFilter}
        onMediaFilterChange={handleMediaFilterChange}
        scanning={scanning}
        quarantineCount={quarantineBatches.length}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onClearCache={handleClearCache}
        onOpenGuide={() => setGuideOpen(true)}
        onPickFolder={handlePickFolder}
        onRescan={() => rootDir && runScan(rootDir, scanMode, mediaFilter)}
        onCancelScan={handleCancelScan}
        onOpenQuarantineHistory={() => setHistoryOpen(true)}
      />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className={`fixed right-5 top-16 z-40 flex max-w-md items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-xs font-medium shadow-lg ${
            toast.kind === "success"
              ? "border-emerald-200 bg-white text-stone-800 dark:border-emerald-500/30 dark:bg-[#1B1B1F] dark:text-zinc-100"
              : "border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-500/30 dark:bg-rose-950/90 dark:text-rose-200"
          }`}
        >
          {toast.kind === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
          )}
          <span className="flex-1">{toast.text}</span>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* Main Content Area */}
      {scanning && rootDir ? (
        <ScanProgressView
          rootDir={rootDir}
          mediaFilter={mediaFilter}
          progress={progress}
          onCancel={handleCancelScan}
        />
      ) : !scanResult ? (
        <EmptyWelcome
          runtimeMode={runtimeInfo.mode}
          defaultNasRoot={runtimeInfo.defaultRoot}
          scanMode={scanMode}
          onScanModeChange={setScanMode}
          mediaFilter={mediaFilter}
          onMediaFilterChange={setMediaFilter}
          onPickFolder={handlePickFolder}
          onScanDefaultNas={() =>
            runScan(runtimeInfo.defaultRoot ?? "/photos", scanMode, mediaFilter)
          }
        />
      ) : scanResult.duplicateGroups.length === 0 ? (
        <main className="flex flex-1 flex-col items-center justify-center overflow-y-auto p-6">
          <div className="w-full max-w-xl rounded-2xl border border-stone-200 bg-white p-7 shadow-xs dark:border-zinc-800 dark:bg-[#141417]">
            <div className="flex items-start gap-4">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-stone-900 dark:text-zinc-100">
                  {scanResult.scanMode === "exact"
                    ? "No se encontraron duplicados exactos (bit a bit)"
                    : scanResult.scanMode === "filename"
                    ? `No se encontraron ${mediaNoun} con el mismo nombre base`
                    : "No se encontraron duplicados visuales"}
                </h2>
                <p className="mt-1 text-xs leading-relaxed text-stone-500 dark:text-zinc-400">
                  Se revisaron{" "}
                  <strong className="text-stone-800 dark:text-zinc-200">
                    {scanResult.totalPhotosScanned.toLocaleString("es-ES")}{" "}
                    {mediaNoun}
                  </strong>{" "}
                  en {formatDuration(scanResult.durationMs)}.
                </p>
              </div>
            </div>

            {/* Diagnostic Breakdown */}
            {diag && (
              <div className="mt-5 grid grid-cols-3 gap-2.5 rounded-xl border border-stone-200/80 bg-stone-50/70 p-3.5 text-center dark:border-zinc-800 dark:bg-[#1B1B1F]">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
                    Mismo tamaño exacto
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-stone-900 dark:text-zinc-100 tabular-nums">
                    {diag.sameSizeCandidates.toLocaleString("es-ES")}
                  </p>
                </div>
                <div className="border-x border-stone-200 dark:border-zinc-800">
                  <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
                    Mismo nombre base
                  </p>
                  <p className="mt-0.5 text-sm font-semibold text-amber-600 dark:text-amber-400 tabular-nums">
                    {diag.sameNameGroupsHint.toLocaleString("es-ES")} grupos
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-stone-400 dark:text-zinc-500">
                    Errores lectura/red
                  </p>
                  <p
                    className={`mt-0.5 text-sm font-semibold tabular-nums ${
                      diag.readErrors + diag.walkErrors > 0
                        ? "text-rose-600 dark:text-rose-400"
                        : "text-stone-900 dark:text-zinc-100"
                    }`}
                  >
                    {(diag.readErrors + diag.walkErrors).toLocaleString("es-ES")}
                  </p>
                </div>
              </div>
            )}

            {/* Why duplicates might not match bit-for-bit + 1-click switch */}
            {scanResult.scanMode === "exact" && (
              <div className="mt-4 rounded-xl border border-amber-300/80 bg-amber-50/70 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
                <div className="flex items-start gap-2.5">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <div className="space-y-2 text-xs leading-relaxed text-amber-950 dark:text-amber-200">
                    {diag && diag.sameNameGroupsHint > 0 ? (
                      <p>
                        <strong>¡Pista detectada!</strong> Hay{" "}
                        <strong>
                          {diag.sameNameGroupsHint.toLocaleString("es-ES")} grupos (
                          {diag.sameNameFilesHint.toLocaleString("es-ES")}{" "}
                          {mediaNoun})
                        </strong>{" "}
                        con el <strong>mismo nombre base</strong> pero distinto peso
                        en bytes. Esto pasa constantemente al copiar archivos entre
                        iPhone/Android/PC (recompresión de Google Fotos, conversión
                        HEIC ↔ JPG o cambios en metadatos).
                      </p>
                    ) : (
                      <p>
                        Si sabes que hay {mediaNoun}{" "}
                        {mediaNoun === "fotos" ? "repetidas" : "repetidos"}, lo más
                        probable es que hayan cambiado de tamaño o formato entre
                        dispositivos (WhatsApp, iCloud/Google Fotos, recompresión o
                        metadatos modificados). Prueba con el modo{" "}
                        <strong>Visual</strong> o <strong>Mismo nombre</strong>:
                      </p>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {diag && diag.sameNameGroupsHint > 0 && (
                        <button
                          type="button"
                          onClick={() => rootDir && runScan(rootDir, "filename")}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 transition hover:bg-amber-400"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          Ver {diag.sameNameGroupsHint} grupos por nombre (rápido)
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => rootDir && runScan(rootDir, "visual")}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/80 bg-white px-3 py-1.5 text-xs font-semibold text-amber-950 transition hover:bg-amber-100 dark:border-amber-500/40 dark:bg-[#1B1B1F] dark:text-amber-300 dark:hover:bg-amber-500/20"
                      >
                        <Eye className="h-3.5 w-3.5" />
                        Buscar duplicados visuales (dHash)
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Surface any real read/walk errors if they happened */}
            {diag && diag.sampleErrors.length > 0 && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/70 p-3 text-xs text-rose-900 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-200">
                <p className="font-semibold">
                  Algunos archivos/carpetas no se pudieron leer:
                </p>
                <ul className="mt-1.5 max-h-28 overflow-y-auto space-y-1 font-mono-path text-[11px] opacity-90">
                  {diag.sampleErrors.map((err, i) => (
                    <li key={i} className="truncate">
                      {err}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={handlePickFolder}
                className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                Elegir otra carpeta
              </button>
            </div>
          </div>
        </main>
      ) : (
        <>
          {/* Compact Scan Summary Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-stone-200/80 bg-stone-50/90 px-4 py-2 text-xs text-stone-600 dark:border-zinc-800/80 dark:bg-[#111114] dark:text-zinc-400">
            <div className="flex flex-wrap items-center gap-4 tabular-nums">
              <span>
                <strong className="font-semibold text-stone-900 dark:text-zinc-100">
                  {scanResult.totalPhotosScanned.toLocaleString("es-ES")}
                </strong>{" "}
                {mediaNoun === "fotos" ? "fotos analizadas" : `${mediaNoun} analizados`}
              </span>
              <span className="text-stone-300 dark:text-zinc-700">|</span>
              <span>
                <strong className="font-semibold text-stone-900 dark:text-zinc-100">
                  {scanResult.duplicateGroups.length.toLocaleString("es-ES")}
                </strong>{" "}
                grupos ({scanResult.totalDuplicateFiles} archivos)
              </span>
              <span className="text-stone-300 dark:text-zinc-700">|</span>
              <span className="inline-flex items-center gap-1.5">
                <HardDrive className="h-3.5 w-3.5 text-amber-500" />
                <strong className="font-semibold text-amber-700 dark:text-amber-400">
                  {formatBytes(scanResult.totalReclaimableBytes)}
                </strong>{" "}
                recuperables
              </span>
            </div>

            <div className="flex items-center gap-3 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
              {scanResult.scanMode === "exact" && (
                <span>
                  {scanResult.totalPhotosScanned > 0
                    ? Math.round(
                        (scanResult.skippedUniqueSize /
                          scanResult.totalPhotosScanned) *
                          100
                      )
                    : 0}
                  % omitidos por tamaño único
                </span>
              )}
              {diag && diag.exifThumbHits > 0 && scanResult.scanMode === "visual" && (
                <span className="text-emerald-600 dark:text-emerald-400">
                  {diag.exifThumbHits.toLocaleString("es-ES")} por miniatura EXIF
                </span>
              )}
              {diag && diag.cacheHits > 0 && (
                <span className="text-amber-700 dark:text-amber-400">
                  {diag.cacheHits.toLocaleString("es-ES")} desde caché SQLite
                </span>
              )}
              {diag && diag.undecodableVisual > 0 && scanResult.scanMode === "visual" && (
                <span>
                  {diag.undecodableVisual} sin decodificar
                </span>
              )}
              {diag && diag.readErrors + diag.walkErrors > 0 && (
                <span className="text-rose-500">
                  {diag.readErrors + diag.walkErrors} errores lectura
                </span>
              )}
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
              totalGroupsCount={activeGroups.length}
              ignoredCount={ignoredGroupHashes.size}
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
              onRestoreIgnored={() => setIgnoredGroupHashes(new Set())}
            />

            <GroupInspector
              runtimeMode={runtimeInfo.mode}
              group={activeGroup}
              markedIds={markedIds}
              onToggleFile={handleToggleFile}
              onKeepOnlyFile={handleKeepOnlyFile}
              onRevealFile={handleRevealPath}
              onOpenCompareGrid={() => setCompareGridOpen(true)}
              onIgnoreGroup={handleIgnoreGroup}
            />
          </main>

          {/* Sticky Bottom Action Bar */}
          <footer className="flex h-14 shrink-0 items-center justify-between gap-4 border-t border-stone-200/90 bg-white px-5 shadow-[0_-2px_10px_rgba(0,0,0,0.03)] dark:border-zinc-800/90 dark:bg-[#141417]">
            <div className="flex items-center gap-3 text-xs">
              {selectionStats.selectedCount === 0 ? (
                <span className="flex items-center gap-2 text-stone-500 dark:text-zinc-400">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  Usa el panel izquierdo para aplicar tu prioridad de carpetas en un
                  clic, o marca copias manualmente.
                </span>
              ) : (
                <div className="flex items-center gap-3 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/90 px-2.5 py-1 font-semibold text-amber-950 dark:bg-amber-500/20 dark:text-amber-300">
                    {selectionStats.selectedCount} archivo
                    {selectionStats.selectedCount === 1 ? "" : "s"} seleccionado
                    {selectionStats.selectedCount === 1 ? "" : "s"}
                  </span>
                  <span className="text-stone-600 dark:text-zinc-400">
                    Espacio a liberar:{" "}
                    <strong className="font-semibold text-stone-900 dark:text-zinc-100">
                      {formatBytes(selectionStats.selectedBytes)}
                    </strong>
                  </span>
                  {hasUnsafeSelection && (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-medium">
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
                  className="rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-xs font-medium text-stone-600 hover:bg-stone-50 dark:border-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:hover:bg-zinc-800"
                >
                  Deseleccionar
                </button>
              )}
              <button
                id="btn-open-quarantine-confirm"
                type="button"
                disabled={selectionStats.selectedCount === 0 || hasUnsafeSelection}
                onClick={() => setConfirmOpen(true)}
                className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-stone-800 disabled:cursor-not-allowed disabled:opacity-40 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
              >
                <Archive className="h-3.5 w-3.5 text-amber-400 dark:text-zinc-950" />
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
        onReveal={(p) => handleRevealPath(p, "dir")}
        onClose={() => setHistoryOpen(false)}
      />

      <ServerFolderModal
        open={folderModalOpen}
        initialPath={rootDir ?? runtimeInfo.defaultRoot ?? "/photos"}
        onSelect={(path) => {
          setFolderModalOpen(false);
          void runScan(path, scanMode, mediaFilter);
        }}
        onClose={() => setFolderModalOpen(false)}
      />

      <CompareGridModal
        group={compareGridOpen ? activeGroup : null}
        markedIds={markedIds}
        onToggleFile={handleToggleFile}
        onKeepOnlyFile={handleKeepOnlyFile}
        onRevealFile={handleRevealPath}
        onIgnoreGroup={handleIgnoreGroup}
        onClose={() => setCompareGridOpen(false)}
      />

      <GuideModal open={guideOpen} onClose={() => setGuideOpen(false)} />
    </div>
  );
}

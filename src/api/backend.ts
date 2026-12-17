import type {
  DuplicateGroup,
  MediaFilter,
  QuarantineBatch,
  QuarantineRequestItem,
  QuarantineResult,
  RestoreResult,
  ScanMode,
  ScanProgress,
  ScanResult,
} from "../types";

export type RuntimeMode = "tauri" | "server" | "demo";

export interface RuntimeInfo {
  mode: RuntimeMode;
  defaultRoot: string | null;
}

export interface ServerBrowseResult {
  root: string;
  current: string;
  parent: string | null;
  dirs: Array<{ name: string; path: string }>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

let detectedRuntime: RuntimeInfo = {
  mode: isTauriRuntime() ? "tauri" : "demo",
  defaultRoot: null,
};

export function getRuntimeInfo(): RuntimeInfo {
  return detectedRuntime;
}

/**
 * Probes `/api/health` once at startup when not inside Tauri so the same built bundle
 * seamlessly runs as a native Desktop App (Tauri), Docker NAS Web App (Axum), or Demo Preview.
 */
export async function detectRuntime(): Promise<RuntimeInfo> {
  if (isTauriRuntime()) {
    detectedRuntime = { mode: "tauri", defaultRoot: null };
    return detectedRuntime;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch("/api/health", { signal: controller.signal });
    clearTimeout(timer);
    if (res.ok) {
      const data = (await res.json()) as {
        ok?: boolean;
        mode?: string;
        defaultRoot?: string;
      };
      if (data.ok && data.mode === "docker") {
        detectedRuntime = {
          mode: "server",
          defaultRoot: data.defaultRoot ?? "/photos",
        };
        return detectedRuntime;
      }
    }
  } catch {
    // Not served by Docker backend -> fall back to demo mode
  }

  detectedRuntime = { mode: "demo", defaultRoot: null };
  return detectedRuntime;
}

async function apiJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  if (!res.ok) {
    const errMsg =
      parsed && typeof parsed === "object" && "error" in parsed
        ? String((parsed as { error: unknown }).error)
        : text || `HTTP ${res.status}`;
    throw new Error(errMsg);
  }
  return parsed as T;
}

// ---------------------------------------------------------------------------
// Realistic browser demo dataset (only used when running outside Tauri & Docker)
// ---------------------------------------------------------------------------
function makeSvgPhoto(title: string, c1: string, c2: string, accent: string, tag: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="560" viewBox="0 0 800 560">
    <defs>
      <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${c1}"/>
        <stop offset="100%" stop-color="${c2}"/>
      </linearGradient>
    </defs>
    <rect width="800" height="560" fill="url(#g)"/>
    <circle cx="620" cy="140" r="68" fill="${accent}" opacity="0.82"/>
    <path d="M0 430 L190 280 L360 390 L540 240 L800 410 L800 560 L0 560 Z" fill="#18181b" opacity="0.28"/>
    <path d="M0 470 L250 350 L490 450 L720 330 L800 390 L800 560 L0 560 Z" fill="#18181b" opacity="0.42"/>
    <rect x="32" y="32" rx="10" width="144" height="34" fill="#18181b" opacity="0.55"/>
    <text x="50" y="54" font-family="system-ui, sans-serif" font-size="14" font-weight="600" fill="#ffffff">${tag}</text>
    <text x="36" y="520" font-family="system-ui, sans-serif" font-size="24" font-weight="600" fill="#ffffff" opacity="0.92">${title}</text>
  </svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const DEMO_THUMBS: Record<string, string> = {
  "9f2a4c8e1b0d": makeSvgPhoto("Atardecer en Menorca", "#e07a5f", "#3d405b", "#f2cc8f", "4032 × 3024"),
  "4b81d3f09e7a": makeSvgPhoto("Cumpleaños en familia", "#457b9d", "#1d3557", "#a8dadc", "4000 × 3000"),
  "c3e910a77f22": makeSvgPhoto("Ruta Picos de Europa", "#52796f", "#2f3e46", "#cad2c5", "6000 × 4000"),
  "d1208b6f4e11": makeSvgPhoto("Playa de Bolonia", "#0077b6", "#023e8a", "#90e0ef", "4032 × 3024"),
  "v8a3f90c21ee": makeSvgPhoto("Vídeo · Fiesta en la playa", "#7b2cbf", "#1b263b", "#ff9f1c", "1920 × 1080 · 0:42"),
};

let demoBatches: QuarantineBatch[] = [];
let demoQuarantinedPaths = new Set<string>();

function buildDemoScanResult(mode: ScanMode, mediaFilter: MediaFilter): ScanResult {
  const root = "/Volumes/personal_folder/Photos";
  const now = Date.now();
  const day = 86_400_000;

  const rawGroups: Array<{
    shortHash: string;
    mediaType: "photo" | "video";
    matchKind: "exact" | "filename" | "visual";
    similarityPct: number | null;
    copies: Array<{
      rel: string;
      size: number;
      w: number;
      h: number;
      ext: string;
      daysAgo: number;
      durationMs?: number | null;
    }>;
  }> = [
    {
      shortHash: "9f2a4c8e1b0d",
      mediaType: "photo",
      matchKind: mode === "filename" ? "filename" : mode === "visual" ? "visual" : "exact",
      similarityPct: mode === "filename" ? null : 100,
      copies: [
        { rel: "PC_Camara/2025/Verano_Menorca/IMG_4821.jpg", size: 6_420_112, w: 4032, h: 3024, ext: "jpg", daysAgo: 180 },
        { rel: "iPhone_15_Pro/DCIM/2025_08/IMG_4821.HEIC", size: mode === "exact" ? 6_420_112 : 3_110_400, w: 4032, h: 3024, ext: mode === "exact" ? "jpg" : "heic", daysAgo: 179 },
        { rel: "Movil_Antiguo/Backup_2025/IMG_4821 (1).jpg", size: mode === "exact" ? 6_420_112 : 6_418_900, w: 4032, h: 3024, ext: "jpg", daysAgo: 120 },
      ],
    },
    {
      shortHash: "c3e910a77f22",
      mediaType: "photo",
      matchKind: mode === "filename" ? "filename" : mode === "visual" ? "visual" : "exact",
      similarityPct: mode === "filename" ? null : 98,
      copies: [
        { rel: "PC_Camara/2024/Asturias/DSC02914.jpg", size: 11_840_500, w: 6000, h: 4000, ext: "jpg", daysAgo: 420 },
        { rel: "Movil_Antiguo/Exportadas/DSC02914.jpg", size: mode === "exact" ? 11_840_500 : 4_210_100, w: mode === "exact" ? 6000 : 3000, h: mode === "exact" ? 4000 : 2000, ext: "jpg", daysAgo: 310 },
      ],
    },
    {
      shortHash: "4b81d3f09e7a",
      mediaType: "photo",
      matchKind: mode === "filename" ? "filename" : mode === "visual" ? "visual" : "exact",
      similarityPct: mode === "filename" ? null : 95,
      copies: [
        { rel: "iPhone_15_Pro/DCIM/2025_03/IMG_3109.jpg", size: 4_912_340, w: 4000, h: 3000, ext: "jpg", daysAgo: 260 },
        { rel: "Movil_Antiguo/Camera/IMG_3109.jpg", size: 4_912_340, w: 4000, h: 3000, ext: "jpg", daysAgo: 258 },
        { rel: "Backup_WhatsApp/Sent/IMG-20250312-WA0014.jpg", size: mode === "exact" ? 4_912_340 : 412_800, w: mode === "exact" ? 4000 : 1600, h: mode === "exact" ? 3000 : 1200, ext: "jpg", daysAgo: 257 },
      ],
    },
    {
      shortHash: "d1208b6f4e11",
      mediaType: "photo",
      matchKind: mode === "filename" ? "filename" : mode === "visual" ? "visual" : "exact",
      similarityPct: mode === "filename" ? null : 100,
      copies: [
        { rel: "PC_Camara/2025/Cadiz/IMG_5190.jpg", size: 5_380_024, w: 4032, h: 3024, ext: "jpg", daysAgo: 145 },
        { rel: "iPhone_15_Pro/DCIM/2025_07/IMG_5190.jpg", size: 5_380_024, w: 4032, h: 3024, ext: "jpg", daysAgo: 144 },
      ],
    },
    {
      shortHash: "v8a3f90c21ee",
      mediaType: "video",
      matchKind: mode === "filename" ? "filename" : mode === "visual" ? "visual" : "exact",
      similarityPct: mode === "filename" ? null : 99,
      copies: [
        { rel: "MobileBackup/2025/VID_20250814_211022.mp4", size: 148_900_120, w: 1920, h: 1080, ext: "mp4", daysAgo: 90, durationMs: 42_300 },
        { rel: "GPhotos/2025/VID_20250814_211022.mp4", size: mode === "exact" ? 148_900_120 : 62_450_000, w: 1920, h: 1080, ext: "mp4", daysAgo: 88, durationMs: 42_100 },
      ],
    },
  ];

  const groups: DuplicateGroup[] = [];
  for (const g of rawGroups) {
    if (mediaFilter === "photos" && g.mediaType !== "photo") continue;
    if (mediaFilter === "videos" && g.mediaType !== "video") continue;
    const activeFiles = g.copies
      .filter((c) => !demoQuarantinedPaths.has(`${root}/${c.rel}`))
      .map((c) => {
        const parts = c.rel.split("/");
        const fileName = parts[parts.length - 1];
        const topFolder = parts[0];
        const parentFolder = parts.slice(0, -1).join("/");
        return {
          id: c.rel,
          path: `${root}/${c.rel}`,
          relativePath: c.rel,
          fileName,
          parentFolder,
          topFolder,
          size: c.size,
          modifiedMs: now - c.daysAgo * day,
          extension: c.ext,
          mediaType: g.mediaType,
          width: c.w,
          height: c.h,
          durationMs: c.durationMs ?? null,
        };
      });

    if (activeFiles.length < 2) continue;
    const maxSize = Math.max(...activeFiles.map((f) => f.size));
    const sumSize = activeFiles.reduce((acc, f) => acc + f.size, 0);
    groups.push({
      hash: `${g.shortHash}0000000000000000000000000000000000000000000000000000`,
      shortHash: g.shortHash,
      matchKind: g.matchKind,
      similarityPct: g.similarityPct,
      size: maxSize,
      reclaimableBytes: sumSize - maxSize,
      files: activeFiles,
      topFolders: Array.from(new Set(activeFiles.map((f) => f.topFolder))).sort(),
    });
  }

  groups.sort((a, b) => b.reclaimableBytes - a.reclaimableBytes);

  const buildSummaries = (useTop: boolean) => {
    const map = new Map<string, { files: number; groups: Set<string>; bytes: number }>();
    for (const grp of groups) {
      for (const f of grp.files) {
        const key = useTop ? f.topFolder : f.parentFolder;
        const curr = map.get(key) ?? { files: 0, groups: new Set<string>(), bytes: 0 };
        curr.files += 1;
        curr.groups.add(grp.hash);
        curr.bytes += f.size;
        map.set(key, curr);
      }
    }
    return Array.from(map.entries())
      .map(([folder, v]) => ({
        folder,
        duplicateFiles: v.files,
        groupsInvolved: v.groups.size,
        totalBytes: v.bytes,
      }))
      .sort((a, b) => b.duplicateFiles - a.duplicateFiles);
  };

  return {
    rootDir: root,
    scanMode: mode,
    mediaFilter,
    totalPhotosScanned: mediaFilter === "videos" ? 1_420 : mediaFilter === "all" ? 12_675 : 11_255,
    skippedUniqueSize: 11_133,
    partialHashed: 122,
    fullHashed: 14,
    duplicateGroups: groups,
    totalDuplicateFiles: groups.reduce((acc, g) => acc + g.files.length, 0),
    totalReclaimableBytes: groups.reduce((acc, g) => acc + g.reclaimableBytes, 0),
    topFolders: buildSummaries(true),
    parentFolders: buildSummaries(false),
    diagnostics: {
      sameSizeCandidates: 122,
      sameNameGroupsHint: 4,
      sameNameFilesHint: 10,
      cacheHits: 0,
      exifThumbHits: mode === "visual" ? 9840 : 0,
      walkErrors: 0,
      readErrors: 0,
      skippedSymlinks: 0,
      undecodableVisual: 0,
      sampleErrors: [],
    },
    durationMs: 1120,
    cancelled: false,
  };
}

// ---------------------------------------------------------------------------
// Public API (transparently bridges Tauri v2, Docker HTTP API, or Demo fallback)
// ---------------------------------------------------------------------------

export function getFileStreamUrl(path: string): string {
  return `/api/file?path=${encodeURIComponent(path)}`;
}

export async function browseServerDirs(path?: string): Promise<ServerBrowseResult> {
  const qs = path ? `?path=${encodeURIComponent(path)}` : "";
  return apiJson<ServerBrowseResult>(`/api/dirs${qs}`);
}

export async function pickFolderDialog(): Promise<string | null> {
  if (detectedRuntime.mode === "tauri") {
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Selecciona la carpeta raíz de fotos y vídeos (NAS o local)",
    });
    return typeof selected === "string" ? selected : null;
  }
  if (detectedRuntime.mode === "server") {
    return detectedRuntime.defaultRoot ?? "/photos";
  }
  return "/Volumes/personal_folder/Photos";
}

export async function startScan(
  rootDir: string,
  scanMode: ScanMode,
  mediaFilter: MediaFilter,
  onProgress: (progress: ScanProgress) => void
): Promise<ScanResult> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    const { listen } = await import("@tauri-apps/api/event");
    const unlisten = await listen<ScanProgress>("scan-progress", (event) => {
      onProgress(event.payload);
    });
    try {
      return await invoke<ScanResult>("scan_directory", {
        rootDir,
        scanMode,
        mediaFilter,
      });
    } finally {
      unlisten();
    }
  }

  if (detectedRuntime.mode === "server") {
    await apiJson("/api/scan", {
      method: "POST",
      body: JSON.stringify({ rootDir, scanMode, mediaFilter }),
    });

    while (true) {
      await new Promise((r) => setTimeout(r, 250));
      const status = await apiJson<{
        running: boolean;
        progress: ScanProgress | null;
        result: ScanResult | null;
        error: string | null;
      }>("/api/scan/status");

      if (status.progress) {
        onProgress(status.progress);
      }
      if (!status.running) {
        if (status.error) {
          throw new Error(status.error);
        }
        if (status.result) {
          return status.result;
        }
        throw new Error("El escaneo finalizó sin resultados.");
      }
    }
  }

  // Demo mode
  const phases: ScanProgress[] =
    scanMode === "visual"
      ? [
          { phase: "walking", filesFound: 5400, processed: 5400, total: 0, currentPath: `${rootDir}/PC_Camara/2025` },
          { phase: "visual_hash", filesFound: 11255, processed: 11255, total: 11255, currentPath: `${rootDir}/iPhone_15_Pro/DCIM` },
        ]
      : [
          { phase: "walking", filesFound: 5400, processed: 5400, total: 0, currentPath: `${rootDir}/PC_Camara/2025` },
          { phase: "partial_hash", filesFound: 11255, processed: 122, total: 122, currentPath: `${rootDir}/iPhone_15_Pro/DCIM` },
          { phase: "full_hash", filesFound: 11255, processed: 14, total: 14, currentPath: `${rootDir}/Backup_WhatsApp/Sent` },
        ];
  for (const p of phases) {
    onProgress(p);
    await new Promise((r) => setTimeout(r, 150));
  }
  return buildDemoScanResult(scanMode, mediaFilter);
}

export async function cancelActiveScan(): Promise<void> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("cancel_scan");
    return;
  }
  if (detectedRuntime.mode === "server") {
    await apiJson("/api/scan/cancel", { method: "POST" });
  }
}

const thumbCache = new Map<string, string | null>();

export async function fetchThumbnail(
  path: string,
  shortHash: string,
  maxDim = 360
): Promise<string | null> {
  const cacheKey = `${path}::${maxDim}`;
  if (thumbCache.has(cacheKey)) {
    return thumbCache.get(cacheKey) ?? null;
  }

  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    try {
      const res = await invoke<string | null>("get_thumbnail", {
        path,
        maxDim,
      });
      thumbCache.set(cacheKey, res);
      return res;
    } catch {
      thumbCache.set(cacheKey, null);
      return null;
    }
  }

  if (detectedRuntime.mode === "server") {
    try {
      const res = await apiJson<{ dataUrl: string | null }>(
        `/api/thumbnail?path=${encodeURIComponent(path)}&maxDim=${maxDim}`
      );
      thumbCache.set(cacheKey, res.dataUrl);
      return res.dataUrl;
    } catch {
      thumbCache.set(cacheKey, null);
      return null;
    }
  }

  const dataUrl = DEMO_THUMBS[shortHash] ?? null;
  thumbCache.set(cacheKey, dataUrl);
  return dataUrl;
}

export async function quarantineFiles(
  rootDir: string,
  items: QuarantineRequestItem[]
): Promise<QuarantineResult> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<QuarantineResult>("quarantine_files", { rootDir, items });
  }
  if (detectedRuntime.mode === "server") {
    return apiJson<QuarantineResult>("/api/quarantine", {
      method: "POST",
      body: JSON.stringify({ rootDir, items }),
    });
  }

  const batchId = `lote_${new Date().toISOString().replace(/[-:T.Z]/g, "").slice(0, 14)}`;
  const qDir = `${rootDir}/_photodedup_quarantine/${batchId}`;
  const moved = items.map((i) => {
    demoQuarantinedPaths.add(i.path);
    return {
      originalPath: i.path,
      quarantinePath: `${qDir}/${i.relativePath}`,
      relativePath: i.relativePath,
      size: i.size,
      hash: i.hash,
    };
  });
  const batch: QuarantineBatch = {
    batchId,
    createdAt: new Date().toISOString(),
    rootDir,
    quarantineDir: qDir,
    fileCount: moved.length,
    totalBytes: moved.reduce((acc, i) => acc + i.size, 0),
    items: moved,
  };
  demoBatches = [batch, ...demoBatches];
  return { batch, errors: [] };
}

export async function listQuarantineBatches(rootDir: string): Promise<QuarantineBatch[]> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<QuarantineBatch[]>("list_quarantine_batches", { rootDir });
  }
  if (detectedRuntime.mode === "server") {
    return apiJson<QuarantineBatch[]>(
      `/api/quarantine/batches?rootDir=${encodeURIComponent(rootDir)}`
    );
  }
  return demoBatches;
}

export async function restoreQuarantineBatch(batchDir: string): Promise<RestoreResult> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<RestoreResult>("restore_quarantine_batch", { batchDir });
  }
  if (detectedRuntime.mode === "server") {
    return apiJson<RestoreResult>("/api/quarantine/restore", {
      method: "POST",
      body: JSON.stringify({ batchDir }),
    });
  }
  const batch = demoBatches.find((b) => b.quarantineDir === batchDir);
  if (!batch) return { restoredCount: 0, errors: ["Lote no encontrado"] };
  for (const item of batch.items) {
    demoQuarantinedPaths.delete(item.originalPath);
  }
  demoBatches = demoBatches.filter((b) => b.quarantineDir !== batchDir);
  return { restoredCount: batch.items.length, errors: [] };
}

export async function deleteQuarantineBatch(batchDir: string): Promise<void> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("delete_quarantine_batch", { batchDir });
    return;
  }
  if (detectedRuntime.mode === "server") {
    await apiJson("/api/quarantine/delete", {
      method: "POST",
      body: JSON.stringify({ batchDir }),
    });
    return;
  }
  demoBatches = demoBatches.filter((b) => b.quarantineDir !== batchDir);
}

async function copyTextReliable(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback (needed on non-HTTPS LAN origins)
    }
  }
  if (typeof document !== "undefined") {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(ta);
      return ok;
    } catch {
      return false;
    }
  }
  return false;
}

export async function revealInFolder(
  path: string,
  kind: "file" | "dir" = "file"
): Promise<"opened" | "copied" | "none"> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("reveal_in_folder", { path });
    return "opened";
  }

  if (detectedRuntime.mode === "server" && kind === "file") {
    const url = `/api/file?path=${encodeURIComponent(path)}`;
    window.open(url, "_blank", "noopener,noreferrer");
    return "opened";
  }

  const copied = await copyTextReliable(path);
  return copied ? "copied" : "none";
}

export async function clearScanCache(): Promise<number> {
  if (detectedRuntime.mode === "tauri") {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<number>("clear_scan_cache");
  }
  if (detectedRuntime.mode === "server") {
    const res = await apiJson<{ removed: number }>("/api/cache/clear", {
      method: "POST",
    });
    return res.removed;
  }
  return 0;
}

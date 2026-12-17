export type ScanMode = "exact" | "filename" | "visual";
export type MediaFilter = "photos" | "videos" | "all";

export interface PhotoFile {
  id: string;
  path: string;
  relativePath: string;
  fileName: string;
  parentFolder: string;
  topFolder: string;
  size: number;
  modifiedMs: number;
  extension: string;
  mediaType: "photo" | "video" | string;
  width: number | null;
  height: number | null;
  durationMs: number | null;
}

export interface DuplicateGroup {
  hash: string;
  shortHash: string;
  matchKind: "exact" | "filename" | "visual" | string;
  similarityPct: number | null;
  size: number;
  reclaimableBytes: number;
  files: PhotoFile[];
  topFolders: string[];
}

export interface FolderSummary {
  folder: string;
  duplicateFiles: number;
  groupsInvolved: number;
  totalBytes: number;
}

export interface ScanDiagnostics {
  sameSizeCandidates: number;
  sameNameGroupsHint: number;
  sameNameFilesHint: number;
  cacheHits: number;
  exifThumbHits: number;
  walkErrors: number;
  readErrors: number;
  skippedSymlinks: number;
  undecodableVisual: number;
  sampleErrors: string[];
}

export interface ScanResult {
  rootDir: string;
  scanMode: ScanMode;
  mediaFilter: MediaFilter;
  totalPhotosScanned: number;
  skippedUniqueSize: number;
  partialHashed: number;
  fullHashed: number;
  duplicateGroups: DuplicateGroup[];
  totalDuplicateFiles: number;
  totalReclaimableBytes: number;
  topFolders: FolderSummary[];
  parentFolders: FolderSummary[];
  diagnostics: ScanDiagnostics;
  durationMs: number;
  cancelled: boolean;
}

export interface ScanProgress {
  phase: "walking" | "partial_hash" | "full_hash" | "visual_hash" | "visual_verify" | "finalizing";
  filesFound: number;
  processed: number;
  total: number;
  currentPath: string;
}

export interface QuarantineRequestItem {
  path: string;
  relativePath: string;
  size: number;
  hash: string;
}

export interface QuarantineItem {
  originalPath: string;
  quarantinePath: string;
  relativePath: string;
  size: number;
  hash: string;
}

export interface QuarantineBatch {
  batchId: string;
  createdAt: string;
  rootDir: string;
  quarantineDir: string;
  fileCount: number;
  totalBytes: number;
  items: QuarantineItem[];
}

export interface QuarantineResult {
  batch: QuarantineBatch;
  errors: string[];
}

export interface RestoreResult {
  restoredCount: number;
  errors: string[];
}

export type FolderScope = "top" | "parent";
export type GroupSort = "reclaimable" | "copies" | "name";
export type GroupFilter = "all" | "exact_only" | "selected" | "undecided";

export interface FolderPair {
  id: string;
  folderA: string;
  folderB: string;
  groupCount: number;
  reclaimableBytes: number;
}

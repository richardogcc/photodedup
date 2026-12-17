import type { DuplicateGroup, FolderPair, FolderScope, PhotoFile } from "../types";

function getFolderKey(file: PhotoFile, scope: FolderScope): string {
  return scope === "top" ? file.topFolder : file.parentFolder;
}

/**
 * Applies a ranked folder priority list across all duplicate groups.
 * In each group, keeps the single copy belonging to the highest-priority folder
 * (tie-breaking by shortest path, then oldest modification date) and marks all others for quarantine.
 */
export function selectByFolderPriority(
  groups: DuplicateGroup[],
  priorityOrder: string[],
  scope: FolderScope
): Set<string> {
  const rankMap = new Map<string, number>();
  priorityOrder.forEach((folder, idx) => rankMap.set(folder, idx));

  const marked = new Set<string>();
  for (const group of groups) {
    if (group.files.length < 2) continue;

    const sorted = [...group.files].sort((a, b) => {
      const rankA = rankMap.get(getFolderKey(a, scope)) ?? Number.MAX_SAFE_INTEGER;
      const rankB = rankMap.get(getFolderKey(b, scope)) ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      if (a.relativePath.length !== b.relativePath.length) {
        return a.relativePath.length - b.relativePath.length;
      }
      return a.modifiedMs - b.modifiedMs;
    });

    // Keep index 0, mark the rest
    for (let i = 1; i < sorted.length; i++) {
      marked.add(sorted[i].id);
    }
  }
  return marked;
}

/**
 * Keeps a copy from `targetFolder` in every group that contains it,
 * marking all other copies in those groups for quarantine. Preserves existing
 * selections in groups that do not involve `targetFolder`.
 */
export function selectKeepFolder(
  groups: DuplicateGroup[],
  currentMarked: Set<string>,
  targetFolder: string,
  scope: FolderScope
): Set<string> {
  const next = new Set(currentMarked);

  for (const group of groups) {
    const inTarget = group.files.filter((f) => getFolderKey(f, scope) === targetFolder);
    if (inTarget.length === 0) continue;

    // Pick the cleanest copy inside targetFolder to keep
    const sortedTarget = [...inTarget].sort(
      (a, b) => a.relativePath.length - b.relativePath.length || a.modifiedMs - b.modifiedMs
    );
    const keeperId = sortedTarget[0].id;

    for (const file of group.files) {
      if (file.id === keeperId) {
        next.delete(file.id);
      } else {
        next.add(file.id);
      }
    }
  }

  return next;
}

/**
 * Marks copies inside `targetFolder` for quarantine ONLY in groups that also have
 * at least one copy outside `targetFolder` (or keeps one copy if all copies live inside `targetFolder`).
 */
export function selectDiscardFolder(
  groups: DuplicateGroup[],
  currentMarked: Set<string>,
  targetFolder: string,
  scope: FolderScope
): Set<string> {
  const next = new Set(currentMarked);

  for (const group of groups) {
    const inTarget = group.files.filter((f) => getFolderKey(f, scope) === targetFolder);
    if (inTarget.length === 0) continue;

    const outside = group.files.filter((f) => getFolderKey(f, scope) !== targetFolder);
    if (outside.length > 0) {
      // Ensure at least one outside copy is kept
      const anyOutsideKept = outside.some((f) => !next.has(f.id));
      if (!anyOutsideKept) {
        next.delete(outside[0].id);
      }
      for (const f of inTarget) {
        next.add(f.id);
      }
    } else if (inTarget.length > 1) {
      // All copies are in the same folder: keep one, discard extras
      const sorted = [...inTarget].sort(
        (a, b) => a.relativePath.length - b.relativePath.length || a.modifiedMs - b.modifiedMs
      );
      next.delete(sorted[0].id);
      for (let i = 1; i < sorted.length; i++) {
        next.add(sorted[i].id);
      }
    }
  }

  return next;
}

export function selectByQuickRule(
  groups: DuplicateGroup[],
  rule: "oldest" | "newest" | "shortest_path"
): Set<string> {
  const marked = new Set<string>();
  for (const group of groups) {
    if (group.files.length < 2) continue;

    const sorted = [...group.files].sort((a, b) => {
      if (rule === "oldest") {
        return a.modifiedMs - b.modifiedMs || a.relativePath.length - b.relativePath.length;
      }
      if (rule === "newest") {
        return b.modifiedMs - a.modifiedMs || a.relativePath.length - b.relativePath.length;
      }
      return a.relativePath.length - b.relativePath.length || a.modifiedMs - b.modifiedMs;
    });

    for (let i = 1; i < sorted.length; i++) {
      marked.add(sorted[i].id);
    }
  }
  return marked;
}

export function computeFolderPairs(groups: DuplicateGroup[]): FolderPair[] {
  const map = new Map<string, FolderPair>();

  for (const group of groups) {
    const uniqueTop = Array.from(new Set(group.files.map((f) => f.topFolder))).sort();
    if (uniqueTop.length === 1) {
      const folder = uniqueTop[0];
      const id = `${folder}::${folder}`;
      const existing = map.get(id);
      if (existing) {
        existing.groupCount += 1;
        existing.reclaimableBytes += group.reclaimableBytes;
      } else {
        map.set(id, {
          id,
          folderA: folder,
          folderB: folder,
          groupCount: 1,
          reclaimableBytes: group.reclaimableBytes,
        });
      }
      continue;
    }

    for (let i = 0; i < uniqueTop.length; i++) {
      for (let j = i + 1; j < uniqueTop.length; j++) {
        const a = uniqueTop[i];
        const b = uniqueTop[j];
        const id = `${a}::${b}`;
        const existing = map.get(id);
        if (existing) {
          existing.groupCount += 1;
          existing.reclaimableBytes += group.reclaimableBytes;
        } else {
          map.set(id, {
            id,
            folderA: a,
            folderB: b,
            groupCount: 1,
            reclaimableBytes: group.reclaimableBytes,
          });
        }
      }
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.groupCount - a.groupCount || b.reclaimableBytes - a.reclaimableBytes
  );
}

export interface SelectionStats {
  selectedCount: number;
  selectedBytes: number;
  groupsWithSelection: number;
  unsafeGroupHashes: Set<string>;
}

export function computeSelectionStats(
  groups: DuplicateGroup[],
  markedIds: Set<string>
): SelectionStats {
  let selectedCount = 0;
  let selectedBytes = 0;
  let groupsWithSelection = 0;
  const unsafeGroupHashes = new Set<string>();

  for (const group of groups) {
    let groupMarked = 0;
    for (const file of group.files) {
      if (markedIds.has(file.id)) {
        selectedCount += 1;
        selectedBytes += file.size;
        groupMarked += 1;
      }
    }
    if (groupMarked > 0) {
      groupsWithSelection += 1;
    }
    if (groupMarked === group.files.length) {
      unsafeGroupHashes.add(group.hash);
    }
  }

  return {
    selectedCount,
    selectedBytes,
    groupsWithSelection,
    unsafeGroupHashes,
  };
}

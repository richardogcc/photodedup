import type { DuplicateGroup, FolderPair, FolderScope, PhotoFile } from "../types";

function getFolderKey(file: PhotoFile, scope: FolderScope): string {
  return scope === "top" ? file.topFolder : file.parentFolder;
}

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
      if (b.size !== a.size) return b.size - a.size;
      if (a.relativePath.length !== b.relativePath.length) {
        return a.relativePath.length - b.relativePath.length;
      }
      return a.modifiedMs - b.modifiedMs;
    });

    for (let i = 1; i < sorted.length; i++) {
      marked.add(sorted[i].id);
    }
  }
  return marked;
}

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

    const sortedTarget = [...inTarget].sort(
      (a, b) =>
        b.size - a.size ||
        a.relativePath.length - b.relativePath.length ||
        a.modifiedMs - b.modifiedMs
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
      const anyOutsideKept = outside.some((f) => !next.has(f.id));
      if (!anyOutsideKept) {
        next.delete(outside[0].id);
      }
      for (const f of inTarget) {
        next.add(f.id);
      }
    } else if (inTarget.length > 1) {
      const sorted = [...inTarget].sort(
        (a, b) =>
          b.size - a.size ||
          a.relativePath.length - b.relativePath.length ||
          a.modifiedMs - b.modifiedMs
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
  rule: "oldest" | "newest" | "shortest_path" | "largest"
): Set<string> {
  const marked = new Set<string>();
  for (const group of groups) {
    if (group.files.length < 2) continue;

    const sorted = [...group.files].sort((a, b) => {
      if (rule === "largest") {
        const pxA = (a.width ?? 0) * (a.height ?? 0);
        const pxB = (b.width ?? 0) * (b.height ?? 0);
        if (pxB !== pxA) return pxB - pxA;
        if (b.size !== a.size) return b.size - a.size;
        return a.modifiedMs - b.modifiedMs;
      }
      if (rule === "oldest") {
        return a.modifiedMs - b.modifiedMs || b.size - a.size;
      }
      if (rule === "newest") {
        return b.modifiedMs - a.modifiedMs || b.size - a.size;
      }
      return a.relativePath.length - b.relativePath.length || b.size - a.size;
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

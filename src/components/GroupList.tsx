import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
  Play,
  Search,
  Trash2,
  X,
} from "lucide-react";
import type {
  DuplicateGroup,
  FolderPair,
  GroupFilter,
  GroupSort,
} from "../types";
import {
  folderBadgeClass,
  formatBytes,
  formatVideoDuration,
} from "../utils/format";
import { PhotoThumb } from "./PhotoThumb";

interface GroupListProps {
  groups: DuplicateGroup[];
  totalGroupsCount: number;
  ignoredCount: number;
  selectedGroupHash: string | null;
  markedIds: Set<string>;
  unsafeGroupHashes: Set<string>;
  searchQuery: string;
  sortBy: GroupSort;
  filterBy: GroupFilter;
  activeFolderFilter: string | null;
  activePairFilter: FolderPair | null;
  onSelectGroup: (hash: string) => void;
  onSearchChange: (q: string) => void;
  onSortChange: (sort: GroupSort) => void;
  onFilterChange: (filter: GroupFilter) => void;
  onClearFolderFilters: () => void;
  onRestoreIgnored: () => void;
}

const PAGE_SIZE = 60;

export function GroupList({
  groups,
  totalGroupsCount,
  ignoredCount,
  selectedGroupHash,
  markedIds,
  unsafeGroupHashes,
  searchQuery,
  sortBy,
  filterBy,
  activeFolderFilter,
  activePairFilter,
  onSelectGroup,
  onSearchChange,
  onSortChange,
  onFilterChange,
  onClearFolderFilters,
  onRestoreIgnored,
}: GroupListProps) {
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const visibleGroups = groups.slice(0, visibleLimit);

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-[#F6F5F2] dark:bg-[#0D0D0F]">
      {/* Toolbar */}
      <div className="border-b border-stone-200/80 bg-white/80 px-4 py-3 backdrop-blur-xs space-y-2.5 dark:border-zinc-800/80 dark:bg-[#141417]/80">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400 dark:text-zinc-500" />
            <input
              id="input-search-groups"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Buscar por nombre de archivo o carpeta..."
              className="w-full rounded-lg border border-stone-200 bg-stone-50/70 py-1.5 pl-8 pr-7 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-100 dark:placeholder:text-zinc-500 dark:focus:border-amber-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 dark:text-zinc-500 dark:hover:text-zinc-200"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400 dark:text-zinc-500" />
            <select
              id="select-sort-groups"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as GroupSort)}
              className="rounded-lg border border-stone-200 bg-white py-1.5 pl-8 pr-3 text-xs font-medium text-stone-700 focus:border-amber-500 focus:outline-none dark:border-zinc-800 dark:bg-[#1B1B1F] dark:text-zinc-200"
            >
              <option value="reclaimable">Mayor espacio</option>
              <option value="copies">Más copias</option>
              <option value="name">Nombre A–Z</option>
            </select>
          </div>
        </div>

        {/* Filter Pills */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "Todos"],
                ["exact_only", "Solo ≥ 98%"],
                ["selected", "Con selección"],
                ["undecided", "Sin decidir"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  onFilterChange(key);
                  setVisibleLimit(PAGE_SIZE);
                }}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  filterBy === key
                    ? "bg-stone-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200/80 dark:bg-[#1B1B1F] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
                }`}
              >
                {label}
              </button>
            ))}

            {(activeFolderFilter || activePairFilter) && (
              <button
                type="button"
                onClick={onClearFolderFilters}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-300 dark:hover:bg-amber-500/25"
              >
                <span className="max-w-44 truncate">
                  {activeFolderFilter
                    ? `Carpeta: ${activeFolderFilter}`
                    : activePairFilter
                    ? `${activePairFilter.folderA} ↔ ${activePairFilter.folderB}`
                    : ""}
                </span>
                <X className="h-3 w-3 shrink-0" />
              </button>
            )}

            {ignoredCount > 0 && (
              <button
                type="button"
                onClick={onRestoreIgnored}
                className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium text-stone-600 hover:bg-stone-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
              >
                {ignoredCount} ignorado{ignoredCount === 1 ? "" : "s"} · Mostrar
              </button>
            )}
          </div>

          <span className="text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
            Mostrando{" "}
            <strong className="text-stone-800 dark:text-zinc-200">
              {groups.length}
            </strong>{" "}
            de {totalGroupsCount} grupos
          </span>
        </div>
      </div>

      {/* Group Cards List */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {visibleGroups.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center dark:border-zinc-800 dark:bg-[#141417]/60">
            <p className="text-sm font-medium text-stone-700 dark:text-zinc-200">
              No hay grupos que coincidan con este filtro
            </p>
            <p className="mt-1 text-xs text-stone-500 dark:text-zinc-400">
              Prueba limpiando la búsqueda o el filtro de carpeta activa.
            </p>
          </div>
        ) : (
          visibleGroups.map((group) => {
            const isSelected = selectedGroupHash === group.hash;
            const markedCount = group.files.filter((f) => markedIds.has(f.id)).length;
            const keptCount = group.files.length - markedCount;
            const isUnsafe = unsafeGroupHashes.has(group.hash);
            const firstFile = group.files[0];
            const isVideo = firstFile.mediaType === "video";
            const durText = formatVideoDuration(firstFile.durationMs);

            return (
              <button
                key={group.hash}
                type="button"
                onClick={() => onSelectGroup(group.hash)}
                className={`flex w-full items-center gap-3.5 rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? "border-stone-900 bg-white shadow-sm ring-1 ring-stone-900/10 dark:border-amber-500/80 dark:bg-[#18181C] dark:ring-amber-500/20"
                    : "border-stone-200/90 bg-white/95 hover:border-stone-300 hover:bg-white dark:border-zinc-800/90 dark:bg-[#141417] dark:hover:border-zinc-700 dark:hover:bg-[#18181C]"
                }`}
              >
                {/* Thumbnail */}
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-stone-200/80 bg-stone-100 dark:border-zinc-800 dark:bg-zinc-900">
                  <PhotoThumb
                    path={firstFile.path}
                    shortHash={group.shortHash}
                    extension={firstFile.extension}
                    maxDim={160}
                    className="h-full w-full"
                    alt={firstFile.fileName}
                  />
                  {isVideo && (
                    <span className="absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-black/80 px-1 py-0.5 text-[9px] font-semibold text-amber-300 tabular-nums">
                      <Play className="h-2.5 w-2.5 fill-current" />
                      {durText || "VID"}
                    </span>
                  )}
                  <span className="absolute bottom-1 right-1 rounded bg-stone-900/85 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                    ×{group.files.length}
                  </span>
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <p className="truncate text-sm font-semibold text-stone-900 dark:text-zinc-100">
                        {firstFile.fileName}
                      </p>
                      {group.matchKind === "visual" && group.similarityPct != null && (
                        <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 tabular-nums dark:bg-amber-500/15 dark:text-amber-300">
                          {group.similarityPct}% visual
                        </span>
                      )}
                      {group.matchKind === "filename" && (
                        <span className="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-900 dark:bg-sky-500/15 dark:text-sky-300">
                          Mismo nombre
                        </span>
                      )}
                    </div>
                    <span className="shrink-0 text-xs font-semibold text-stone-700 dark:text-zinc-200 tabular-nums">
                      {formatBytes(group.reclaimableBytes)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-stone-500 dark:text-zinc-400 tabular-nums">
                    <span>máx. {formatBytes(group.size)}</span>
                    {durText && (
                      <>
                        <span>·</span>
                        <span className="text-amber-600 dark:text-amber-400 font-medium">
                          {durText}
                        </span>
                      </>
                    )}
                    {firstFile.width && firstFile.height && (
                      <>
                        <span>·</span>
                        <span>
                          {firstFile.width}×{firstFile.height}
                        </span>
                      </>
                    )}
                    <span>·</span>
                    <span className="uppercase">{firstFile.extension}</span>
                  </div>

                  {/* Compact aggregated pills per top folder */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {(() => {
                      const folderCounts = new Map<
                        string,
                        { kept: number; marked: number }
                      >();
                      for (const file of group.files) {
                        const entry = folderCounts.get(file.topFolder) ?? {
                          kept: 0,
                          marked: 0,
                        };
                        if (markedIds.has(file.id)) {
                          entry.marked += 1;
                        } else {
                          entry.kept += 1;
                        }
                        folderCounts.set(file.topFolder, entry);
                      }

                      return Array.from(folderCounts.entries()).flatMap(
                        ([folder, counts]) => {
                          const pills = [];
                          if (counts.kept > 0) {
                            pills.push(
                              <span
                                key={`${folder}-kept`}
                                className={`inline-flex max-w-48 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium ${folderBadgeClass(folder)}`}
                                title={`${counts.kept} copia(s) conservadas en ${folder}`}
                              >
                                <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-emerald-500" />
                                <span className="truncate">{folder}</span>
                                {counts.kept > 1 && (
                                  <span className="ml-0.5 rounded bg-black/10 px-1 text-[10px] font-semibold tabular-nums dark:bg-white/10">
                                    ×{counts.kept}
                                  </span>
                                )}
                              </span>
                            );
                          }
                          if (counts.marked > 0) {
                            pills.push(
                              <span
                                key={`${folder}-marked`}
                                className="inline-flex max-w-48 items-center gap-1 rounded-md border border-rose-200 bg-rose-50/90 px-1.5 py-0.5 text-[11px] font-medium text-rose-700 line-through decoration-rose-400 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300"
                                title={`${counts.marked} copia(s) a cuarentena en ${folder}`}
                              >
                                <Trash2 className="h-2.5 w-2.5 shrink-0" />
                                <span className="truncate">{folder}</span>
                                {counts.marked > 1 && (
                                  <span className="ml-0.5 rounded bg-rose-500/20 px-1 text-[10px] font-semibold no-underline tabular-nums">
                                    ×{counts.marked}
                                  </span>
                                )}
                              </span>
                            );
                          }
                          return pills;
                        }
                      );
                    })()}
                  </div>
                </div>

                {/* Status Badge */}
                <div className="shrink-0 pl-1">
                  {isUnsafe ? (
                    <span
                      title="Has marcado todas las copias de este grupo"
                      className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-800 dark:bg-rose-500/20 dark:text-rose-300"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      0 copias
                    </span>
                  ) : markedCount > 0 ? (
                    <div className="text-right tabular-nums">
                      <span className="block text-[11px] font-semibold text-rose-600 dark:text-rose-400">
                        -{markedCount}
                      </span>
                      <span className="block text-[10px] text-emerald-600 dark:text-emerald-400">
                        {keptCount} ok
                      </span>
                    </div>
                  ) : (
                    <span className="rounded-md bg-stone-100 px-2 py-1 text-[10px] font-medium text-stone-500 dark:bg-zinc-800 dark:text-zinc-400">
                      Sin elegir
                    </span>
                  )}
                </div>
              </button>
            );
          })
        )}

        {groups.length > visibleLimit && (
          <div className="pt-2 text-center">
            <button
              type="button"
              onClick={() => setVisibleLimit((v) => v + PAGE_SIZE)}
              className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50 dark:border-zinc-800 dark:bg-[#141417] dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              Mostrar {Math.min(PAGE_SIZE, groups.length - visibleLimit)} grupos más (
              {groups.length - visibleLimit} restantes)
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

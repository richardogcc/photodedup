import { useState } from "react";
import {
  AlertTriangle,
  ArrowUpDown,
  CheckCircle2,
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
import { folderBadgeClass, formatBytes } from "../utils/format";
import { PhotoThumb } from "./PhotoThumb";

interface GroupListProps {
  groups: DuplicateGroup[];
  totalGroupsCount: number;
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
}

const PAGE_SIZE = 60;

export function GroupList({
  groups,
  totalGroupsCount,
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
}: GroupListProps) {
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const visibleGroups = groups.slice(0, visibleLimit);

  return (
    <section className="flex min-w-0 flex-1 flex-col bg-[#F6F5F2]">
      {/* Toolbar */}
      <div className="border-b border-stone-200/80 bg-white/80 px-4 py-3 backdrop-blur-xs space-y-2.5">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-stone-400" />
            <input
              id="input-search-groups"
              type="text"
              value={searchQuery}
              onChange={(e) => {
                onSearchChange(e.target.value);
                setVisibleLimit(PAGE_SIZE);
              }}
              placeholder="Buscar por nombre de foto o carpeta..."
              className="w-full rounded-lg border border-stone-200 bg-stone-50/70 py-1.5 pl-8 pr-7 text-xs text-stone-900 placeholder:text-stone-400 focus:border-amber-500 focus:bg-white focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange("")}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <div className="relative flex items-center">
            <ArrowUpDown className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-stone-400" />
            <select
              id="select-sort-groups"
              value={sortBy}
              onChange={(e) => onSortChange(e.target.value as GroupSort)}
              className="rounded-lg border border-stone-200 bg-white py-1.5 pl-8 pr-3 text-xs font-medium text-stone-700 focus:border-amber-500 focus:outline-none"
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
                    ? "bg-stone-900 text-white"
                    : "bg-stone-100 text-stone-600 hover:bg-stone-200/80"
                }`}
              >
                {label}
              </button>
            ))}

            {(activeFolderFilter || activePairFilter) && (
              <button
                type="button"
                onClick={onClearFolderFilters}
                className="inline-flex items-center gap-1 rounded-md border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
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
          </div>

          <span className="text-[11px] text-stone-500 tabular-nums">
            Mostrando <strong className="text-stone-800">{groups.length}</strong> de{" "}
            {totalGroupsCount} grupos
          </span>
        </div>
      </div>

      {/* Group Cards List */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-2">
        {visibleGroups.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center rounded-2xl border border-dashed border-stone-300 bg-white/60 p-6 text-center">
            <p className="text-sm font-medium text-stone-700">
              No hay grupos que coincidan con este filtro
            </p>
            <p className="mt-1 text-xs text-stone-500">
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

            return (
              <button
                key={group.hash}
                type="button"
                onClick={() => onSelectGroup(group.hash)}
                className={`flex w-full items-center gap-3.5 rounded-xl border p-3 text-left transition ${
                  isSelected
                    ? "border-stone-900 bg-white shadow-sm ring-1 ring-stone-900/10"
                    : "border-stone-200/90 bg-white/95 hover:border-stone-300 hover:bg-white"
                }`}
              >
                {/* Thumbnail */}
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-stone-200/80 bg-stone-100">
                  <PhotoThumb
                    path={firstFile.path}
                    shortHash={group.shortHash}
                    extension={firstFile.extension}
                    maxDim={160}
                    className="h-full w-full"
                    alt={firstFile.fileName}
                  />
                  <span className="absolute bottom-1 right-1 rounded bg-stone-900/80 px-1.5 py-0.5 text-[10px] font-semibold text-white tabular-nums">
                    ×{group.files.length}
                  </span>
                </div>

                {/* Details */}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-sm font-semibold text-stone-900">
                      {firstFile.fileName}
                    </p>
                    <span className="shrink-0 text-xs font-semibold text-stone-700 tabular-nums">
                      {formatBytes(group.reclaimableBytes)}
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center gap-2 text-[11px] text-stone-500 tabular-nums">
                    <span>{formatBytes(group.size)} c/u</span>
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

                  {/* Copies per parent/top folder */}
                  <div className="mt-2 flex flex-wrap items-center gap-1.5">
                    {group.files.map((file) => {
                      const isMarked = markedIds.has(file.id);
                      return (
                        <span
                          key={file.id}
                          className={`inline-flex max-w-48 items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] font-medium transition ${
                            isMarked
                              ? "border-rose-200 bg-rose-50/90 text-rose-700 line-through decoration-rose-400"
                              : folderBadgeClass(file.topFolder)
                          }`}
                          title={file.relativePath}
                        >
                          {isMarked ? (
                            <Trash2 className="h-2.5 w-2.5 shrink-0" />
                          ) : (
                            <CheckCircle2 className="h-2.5 w-2.5 shrink-0 text-emerald-600" />
                          )}
                          <span className="truncate">{file.topFolder}</span>
                        </span>
                      );
                    })}
                  </div>
                </div>

                {/* Status Badge */}
                <div className="shrink-0 pl-1">
                  {isUnsafe ? (
                    <span
                      title="Has marcado todas las copias de este grupo"
                      className="inline-flex items-center gap-1 rounded-md bg-rose-100 px-2 py-1 text-[11px] font-semibold text-rose-800"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" />
                      0 copias
                    </span>
                  ) : markedCount > 0 ? (
                    <div className="text-right tabular-nums">
                      <span className="block text-[11px] font-semibold text-rose-700">
                        -{markedCount}
                      </span>
                      <span className="block text-[10px] text-emerald-700">
                        {keptCount} ok
                      </span>
                    </div>
                  ) : (
                    <span className="rounded-md bg-stone-100 px-2 py-1 text-[10px] font-medium text-stone-500">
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
              className="rounded-lg border border-stone-200 bg-white px-4 py-2 text-xs font-medium text-stone-700 shadow-2xs transition hover:bg-stone-50"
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

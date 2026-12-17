export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const k = 1024;
  const idx = Math.min(
    Math.floor(Math.log(bytes) / Math.log(k)),
    units.length - 1
  );
  const value = bytes / Math.pow(k, idx);
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(2)} ${units[idx]}`;
}

export function formatDate(ms: number): string {
  if (!ms) return "—";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(ms));
  } catch {
    return "—";
  }
}

export function formatIsoDate(iso: string): string {
  try {
    return new Intl.DateTimeFormat("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  const secs = ms / 1000;
  if (secs < 60) return `${secs.toFixed(1)} s`;
  const mins = Math.floor(secs / 60);
  const rem = Math.round(secs % 60);
  return `${mins}m ${rem}s`;
}

const FOLDER_BADGE_PALETTE = [
  "bg-sky-50 text-sky-800 border-sky-200/80",
  "bg-amber-50 text-amber-900 border-amber-200/80",
  "bg-emerald-50 text-emerald-800 border-emerald-200/80",
  "bg-orange-50 text-orange-800 border-orange-200/80",
  "bg-teal-50 text-teal-800 border-teal-200/80",
  "bg-stone-100 text-stone-800 border-stone-300/80",
  "bg-cyan-50 text-cyan-800 border-cyan-200/80",
  "bg-lime-50 text-lime-800 border-lime-200/80",
];

export function folderBadgeClass(folderName: string): string {
  let hash = 0;
  for (let i = 0; i < folderName.length; i++) {
    hash = (hash * 31 + folderName.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % FOLDER_BADGE_PALETTE.length;
  return FOLDER_BADGE_PALETTE[idx];
}

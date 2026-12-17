import { useEffect, useState } from "react";
import { Image as ImageIcon } from "lucide-react";
import { fetchThumbnail } from "../api/backend";

interface PhotoThumbProps {
  path: string;
  shortHash: string;
  extension: string;
  maxDim?: number;
  className?: string;
  alt?: string;
}

export function PhotoThumb({
  path,
  shortHash,
  extension,
  maxDim = 320,
  className = "",
  alt = "Miniatura de foto",
}: PhotoThumbProps) {
  const [src, setSrc] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoaded(false);
    fetchThumbnail(path, shortHash, maxDim).then((dataUrl) => {
      if (!cancelled) {
        setSrc(dataUrl);
        setLoaded(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [path, shortHash, maxDim]);

  if (!loaded) {
    return (
      <div
        className={`flex items-center justify-center bg-stone-200/70 dark:bg-zinc-800/80 animate-pulse ${className}`}
      />
    );
  }

  if (!src) {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-1 bg-stone-100 text-stone-500 dark:bg-zinc-900 dark:text-zinc-400 ${className}`}
      >
        <ImageIcon className="h-5 w-5 opacity-60" />
        <span className="text-[10px] font-semibold tracking-wider uppercase">
          {extension || "IMG"}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      className={`object-cover ${className}`}
    />
  );
}

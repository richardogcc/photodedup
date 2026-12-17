import { FolderOpen, ShieldCheck, SlidersHorizontal, Zap } from "lucide-react";
import { isTauriRuntime } from "../api/backend";

interface EmptyWelcomeProps {
  onPickFolder: () => void;
}

export function EmptyWelcome({ onPickFolder }: EmptyWelcomeProps) {
  const isDemo = !isTauriRuntime();

  return (
    <main className="flex flex-1 flex-col items-center justify-center overflow-y-auto px-6 py-12">
      <div className="w-full max-w-2xl">
        <div className="rounded-2xl border border-stone-200/90 bg-white p-8 shadow-xs">
          <div className="flex flex-col items-start gap-5">
            <div className="inline-flex items-center gap-2 rounded-lg border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs font-medium text-stone-600">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-500" />
              Optimizado para Ugreen NAS / SMB · macOS, Windows y Linux
            </div>

            <div className="space-y-2">
              <h2 className="text-2xl font-semibold tracking-tight text-stone-900">
                Limpia fotos duplicadas entre dispositivos sin miedo
              </h2>
              <p className="text-sm leading-relaxed text-stone-600">
                Selecciona la carpeta raíz donde guardas las fotos de tu PC y tus
                móviles. PhotoDedup recorre todas las subcarpetas, detecta copias
                exactas bit a bit y te permite decidir en bloque qué carpeta
                conservar.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                id="btn-welcome-pick-folder"
                type="button"
                onClick={onPickFolder}
                className="inline-flex items-center gap-2 rounded-xl bg-stone-900 px-5 py-2.5 text-sm font-medium text-white shadow-xs transition hover:bg-stone-800 active:scale-[0.99]"
              >
                <FolderOpen className="h-4 w-4 text-amber-400" />
                {isDemo
                  ? "Abrir biblioteca de ejemplo (Ugreen NAS)"
                  : "Seleccionar carpeta de fotos..."}
              </button>
              <span className="text-xs text-stone-500">
                Ignora automáticamente archivos <code className="font-mono-path text-stone-700">._*</code>,{" "}
                <code className="font-mono-path text-stone-700">@eaDir</code> y{" "}
                <code className="font-mono-path text-stone-700">#recycle</code>.
              </span>
            </div>
          </div>

          <div className="mt-8 grid gap-4 border-t border-stone-100 pt-6 sm:grid-cols-3">
            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
                <Zap className="h-3.5 w-3.5 text-amber-600" />
                Cascada rápida en NAS
              </div>
              <p className="text-xs leading-relaxed text-stone-500">
                Descarta tamaños únicos sin abrir archivos, luego valida cabecera/cola
                y confirma con hash BLAKE3 completo.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
                <SlidersHorizontal className="h-3.5 w-3.5 text-amber-600" />
                Prioridad por carpeta
              </div>
              <p className="text-xs leading-relaxed text-stone-500">
                Ordena tus carpetas origen (PC, móvil principal, móvil antiguo) y
                selecciona miles de duplicados en un clic.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-2 text-xs font-semibold text-stone-800">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                Cuarentena reversible
              </div>
              <p className="text-xs leading-relaxed text-stone-500">
                Nunca borra a la primera: mueve copias a{" "}
                <code className="font-mono-path">_photodedup_quarantine</code> con
                restauración en 1 clic.
              </p>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

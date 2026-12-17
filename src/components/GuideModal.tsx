import { useState } from "react";
import {
  ArchiveRestore,
  BookOpen,
  CheckCircle2,
  Eye,
  FileText,
  Fingerprint,
  FolderTree,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";

interface GuideModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideTab = "flujo" | "modos" | "masiva" | "cuarentena";

const TABS: Array<{ id: GuideTab; label: string }> = [
  { id: "flujo", label: "1. Flujo recomendado" },
  { id: "modos", label: "2. Los 3 modos" },
  { id: "masiva", label: "3. Selección masiva" },
  { id: "cuarentena", label: "4. Cuarentena y NAS" },
];

export function GuideModal({ open, onClose }: GuideModalProps) {
  const [tab, setTab] = useState<GuideTab>("flujo");

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Guía de uso de PhotoDedup"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-stone-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#141417]">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-stone-100 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-400">
              <BookOpen className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-stone-900 dark:text-zinc-100">
                Guía rápida de PhotoDedup
              </h2>
              <p className="text-xs text-stone-500 dark:text-zinc-400">
                Cómo limpiar miles de fotos duplicadas de tu NAS en minutos y sin riesgo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-stone-400 hover:bg-stone-100 hover:text-stone-700 dark:text-zinc-500 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Tabs */}
        <div className="flex gap-1 overflow-x-auto border-b border-stone-100 bg-stone-50/70 px-6 py-2 dark:border-zinc-800 dark:bg-[#111114]">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                tab === t.id
                  ? "bg-stone-900 text-white dark:bg-amber-500 dark:text-zinc-950 dark:font-semibold"
                  : "text-stone-600 hover:bg-stone-200/70 hover:text-stone-900 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-100"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-4 text-xs leading-relaxed text-stone-600 dark:text-zinc-300">
          {tab === "flujo" && (
            <>
              <p className="text-stone-700 dark:text-zinc-200">
                Para limpiar una biblioteca grande con fotos de varios dispositivos
                (por ejemplo <code className="font-mono-path text-amber-600 dark:text-amber-400">GPhotos</code>,{" "}
                <code className="font-mono-path text-amber-600 dark:text-amber-400">MobileBackup</code>, PC, etc.),
                el orden más rápido y seguro es hacer <strong>3 pasadas</strong>:
              </p>

              <div className="space-y-3">
                <div className="flex gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 p-3.5 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-[11px] font-bold text-white dark:bg-amber-500 dark:text-zinc-950">
                    1
                  </span>
                  <div>
                    <p className="font-semibold text-stone-900 dark:text-zinc-100">
                      Pasada 1 — Modo «Exacto» (copias idénticas bit a bit)
                    </p>
                    <p className="mt-0.5 text-stone-500 dark:text-zinc-400">
                      100% seguro, sin falsos positivos. Ordena tus carpetas en el panel
                      izquierdo, pulsa <strong>Aplicar orden de prioridad a todo</strong> y
                      mueve a cuarentena.
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 p-3.5 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-[11px] font-bold text-white dark:bg-amber-500 dark:text-zinc-950">
                    2
                  </span>
                  <div>
                    <p className="font-semibold text-stone-900 dark:text-zinc-100">
                      Pasada 2 — Modo «Nombre» (instantáneo)
                    </p>
                    <p className="mt-0.5 text-stone-500 dark:text-zinc-400">
                      Encuentra en segundos la misma foto en distintas carpetas cuando
                      cambió ligeramente el peso (por EXIF, Google Fotos, o{" "}
                      <code className="font-mono-path">.HEIC</code> vs{" "}
                      <code className="font-mono-path">.JPG</code>). Aquí suele ser ideal
                      usar <strong>Conservar mayor resolución / tamaño</strong> o tu orden de
                      carpetas.
                    </p>
                  </div>
                </div>

                <div className="flex gap-3 rounded-xl border border-stone-200/80 bg-stone-50/60 p-3.5 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-stone-900 text-[11px] font-bold text-white dark:bg-amber-500 dark:text-zinc-950">
                    3
                  </span>
                  <div>
                    <p className="font-semibold text-stone-900 dark:text-zinc-100">
                      Pasada 3 — Modo «Visual» (dHash)
                    </p>
                    <p className="mt-0.5 text-stone-500 dark:text-zinc-400">
                      Remata duplicados que además cambiaron de nombre (por ejemplo fotos
                      enviadas por WhatsApp). El primer escaneo visual llena la caché
                      SQLite; a partir de ahí los reescaneos tardan solo unos segundos.
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "modos" && (
            <div className="space-y-3">
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <Fingerprint className="h-4 w-4 text-amber-500" />
                  Exacto (BLAKE3)
                </div>
                <p className="mt-1 text-stone-500 dark:text-zinc-400">
                  Compara el contenido byte a byte. Si una foto se recomprimió o cambió
                  un metadato EXIF, no aparecerá aquí. Ideal como primera limpieza sin
                  tener que revisar foto por foto.
                </p>
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <FileText className="h-4 w-4 text-sky-500" />
                  Nombre (mismo nombre base)
                </div>
                <p className="mt-1 text-stone-500 dark:text-zinc-400">
                  Agrupa archivos que comparten el mismo nombre base ignorando la
                  extensión y sufijos como <code className="font-mono-path">(1)</code> o{" "}
                  <code className="font-mono-path">_copia</code> (ej.{" "}
                  <code className="font-mono-path">20251207_233616.jpg</code> en{" "}
                  <code className="font-mono-path">GPhotos</code> y en{" "}
                  <code className="font-mono-path">MobileBackup</code>). Ojo con nombres
                  genéricos de cámara antigua tipo <code className="font-mono-path">IMG_0001.jpg</code>:
                  échales un vistazo rápido antes de mandar a cuarentena.
                </p>
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <Eye className="h-4 w-4 text-amber-500" />
                  Visual (huella perceptual dHash ≥ 94%)
                </div>
                <p className="mt-1 text-stone-500 dark:text-zinc-400">
                  Compara cómo se ve la imagen (usando miniaturas EXIF de 96 KB para ir
                  rápido). Detecta copias recomprimidas o redimensionadas aunque tengan
                  nombres distintos. Revisa el inspector derecho para confirmar peso y
                  resolución de cada copia antes de elegir.
                </p>
              </div>
            </div>
          )}

          {tab === "masiva" && (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <FolderTree className="h-4 w-4 text-amber-500" />
                  Prioridad de carpetas (panel izquierdo)
                </div>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-stone-500 dark:text-zinc-400">
                  <li>
                    <strong>Carpeta raíz vs Subcarpeta padre</strong>: usa{" "}
                    <em>Carpeta raíz</em> para decidir por dispositivo completo (ej.{" "}
                    <code className="font-mono-path">MobileBackup</code> por encima de{" "}
                    <code className="font-mono-path">GPhotos</code>), o{" "}
                    <em>Subcarpeta padre</em> para afinar por álbum/año.
                  </li>
                  <li>
                    <strong>Flechas ↑ / ↓</strong>: sube arriba del todo la carpeta que
                    quieres conservar siempre como «original».
                  </li>
                  <li>
                    <strong>Aplicar orden de prioridad a todo</strong>: marca
                    automáticamente para cuarentena las copias en carpetas inferiores en
                    todos los grupos a la vez.
                  </li>
                  <li>
                    <strong>Botones Conservar / Descartar</strong> en cada carpeta: actúan
                    solo sobre los grupos donde esa carpeta aparece, garantizando siempre
                    al menos 1 copia viva.
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <Sparkles className="h-4 w-4 text-amber-500" />
                  Cruces entre carpetas y reglas rápidas
                </div>
                <p className="mt-1 text-stone-500 dark:text-zinc-400">
                  Haz clic en un cruce como{" "}
                  <code className="font-mono-path">GPhotos ↔ MobileBackup</code> para
                  filtrar solo los duplicados entre esos dos orígenes, o en{" "}
                  <code className="font-mono-path">GPhotos (internos)</code> para limpiar
                  copias repetidas dentro de una misma carpeta. Usa{" "}
                  <strong>Conservar mayor resolución / tamaño</strong> si prefieres
                  priorizar siempre la calidad por encima de la carpeta.
                </p>
              </div>
            </div>
          )}

          {tab === "cuarentena" && (
            <div className="space-y-3.5">
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 p-4 dark:border-emerald-500/25 dark:bg-emerald-500/10">
                <div className="flex items-center gap-2 font-semibold text-emerald-900 dark:text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  Nunca borra nada a la primera
                </div>
                <p className="mt-1 text-emerald-800 dark:text-emerald-200/90">
                  Al pulsar <strong>Mover a cuarentena</strong>, PhotoDedup mueve los
                  archivos seleccionados a{" "}
                  <code className="font-mono-path">
                    _photodedup_quarantine/lote_.../
                  </code>{" "}
                  dentro del mismo volumen del NAS (es instantáneo) y guarda un{" "}
                  <code className="font-mono-path">manifest.json</code>. Además, bloquea
                  el botón si en algún grupo dejaste 0 copias conservadas.
                </p>
              </div>

              <div className="rounded-xl border border-stone-200/80 bg-stone-50/60 p-4 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <div className="flex items-center gap-2 font-semibold text-stone-900 dark:text-zinc-100">
                  <ArchiveRestore className="h-4 w-4 text-amber-500" />
                  Deshacer o liberar espacio definitivamente
                </div>
                <ul className="mt-2 list-disc space-y-1.5 pl-4 text-stone-500 dark:text-zinc-400">
                  <li>
                    Abre <strong>Cuarentena</strong> arriba a la derecha para ver todos
                    tus lotes movidos.
                  </li>
                  <li>
                    Si te arrepientes de algo, pulsa <strong>Restaurar todo</strong> y cada
                    foto vuelve exactamente a su carpeta original.
                  </li>
                  <li>
                    Cuando compruebes en <strong>Ugreen Photos</strong> que todo está bien,
                    pulsa <strong>Vaciar</strong> (con doble confirmación) para liberar los
                    GB definitivamente.
                  </li>
                </ul>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-stone-200/80 bg-stone-50/60 p-3.5 dark:border-zinc-800 dark:bg-[#1B1B1F]/70">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" />
                <p className="text-stone-500 dark:text-zinc-400">
                  <strong>Consejo para Ugreen Photos</strong>: si Ugreen Photos indexa
                  también la carpeta <code className="font-mono-path">_photodedup_quarantine</code>,
                  una vez comprobado que tus originales siguen intactos vacía la
                  cuarentena desde el botón superior y lanza un reescaneo de biblioteca en
                  Ugreen Photos.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-stone-100 px-6 py-3.5 dark:border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-stone-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-stone-800 dark:bg-amber-500 dark:text-zinc-950 dark:hover:bg-amber-400"
          >
            Entendido
          </button>
        </div>
      </div>
    </div>
  );
}

# PhotoDedup

Aplicación de escritorio multiplataforma (macOS, Windows y Linux) construida con **Rust + Tauri v2 + React + Tailwind CSS v4** para detectar fotos duplicadas en tu NAS (Ugreen NAS / SMB / NFS) o disco local y limpiarlas de forma masiva y segura según su **carpeta origen**.

## Cómo funciona

1. **Motor Rust acelerado para NAS**:
   - **Recorrido paralelo (`jwalk`)**: explora carpetas y subcarpetas con 8 hilos en paralelo para ocultar la latencia de red SMB.
   - **Caché local en SQLite (WAL)**: guarda `(ruta, tamaño, fecha) → BLAKE3 + dHash + dimensiones` en lotes cada 150 fotos; si cancelas a medias o reescaneas, no vuelve a leer las fotos ya analizadas.
   - **3 modos de detección**:
     - **Exacto (BLAKE3)**: cascada `tamaño exacto → huella parcial 32 KB → BLAKE3 completo`.
     - **Mismo nombre**: instantáneo sin descargar fotos; detecta `HEIC ↔ JPG`, cambios de EXIF o sufijos `(1)` / `_copia`.
     - **Visual (dHash perceptual)**: extrae la **miniatura EXIF incrustada en los primeros 96 KB** (con corrección de orientación EXIF) evitando descargar megabytes completos por SMB, y cae a decodificación completa solo cuando la foto no trae miniatura EXIF.
   - Ignora automáticamente archivos basura de macOS y NAS (`._*`, `.DS_Store`, `@eaDir`, `#recycle`, `_photodedup_quarantine`).

2. **Selección masiva por carpeta padre / origen**:
   - Tema oscuro por defecto (con alternador claro/oscuro).
   - Cambia entre **Carpeta raíz** (ej. `PC_Camara`, `iPhone_15_Pro`, `Movil_Antiguo`) o **Subcarpeta padre exacta**.
   - Reordena la prioridad de carpetas y pulsa **Aplicar orden de prioridad a todo**, o usa reglas rápidas (**Mayor resolución/tamaño**, **Más antigua**, **Ruta más corta**) y filtros por **Cruces entre carpetas**.

3. **Cuarentena reversible (sin borrado accidental)**:
   - Nunca permite dejar un grupo con 0 copias conservadas.
   - Mueve los duplicados seleccionados a `<carpeta_raíz>/_photodedup_quarantine/<lote>/` junto a un `manifest.json` para **restaurar en 1 clic** o vaciar definitivamente cuando hayas comprobado tu biblioteca en Ugreen Photos.

## Requisitos previos

- **Node.js 20+** y **pnpm**
- **Rust (rustup)**
- En macOS: Xcode Command Line Tools (`xcode-select --install`)

## Desarrollo local

```bash
pnpm install
pnpm tauri dev
```

## Compilar instaladores

### macOS (binario Universal Apple Silicon + Intel)

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm tauri build -- --target universal-apple-darwin
```

### Plataforma actual (macOS / Windows / Linux)

```bash
pnpm tauri build
```

## Tests del motor Rust

```bash
cd src-tauri
cargo test
```

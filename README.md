# PhotoDedup

Aplicación de escritorio multiplataforma (macOS, Windows y Linux) construida con **Rust + Tauri v2 + React + Tailwind CSS v4** para encontrar fotos **duplicadas exactas** en tu NAS (Ugreen NAS / SMB / NFS) o disco local y limpiarlas de forma masiva y segura según su **carpeta origen**.

## Cómo funciona

1. **Escaneo en cascada optimizado para NAS**:
   - **Fase 1 — Tamaño exacto**: recorre recursivamente carpetas y subcarpetas descartando archivos con tamaño único sin leerlos por red.
   - **Fase 2 — Huella parcial (32 KB)**: lee solo los primeros 16 KB y últimos 16 KB en paralelo (con concurrencia limitada para no saturar SMB).
   - **Fase 3 — Verificación BLAKE3 completa**: confirma bit a bit los duplicados exactos.
   - Ignora automáticamente archivos basura de macOS y NAS (`._*`, `.DS_Store`, `@eaDir`, `#recycle`, `_photodedup_quarantine`).

2. **Selección masiva por carpeta padre / origen**:
   - Cambia entre **Carpeta raíz** (ej. `PC_Camara`, `iPhone_15_Pro`, `Movil_Antiguo`) o **Subcarpeta padre exacta**.
   - Reordena la prioridad de carpetas y pulsa **Aplicar orden de prioridad a todo** para conservar siempre la versión de mayor prioridad.
   - Acciones rápidas por carpeta (**Conservar** / **Descartar**) y filtro de **Cruces entre carpetas**.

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

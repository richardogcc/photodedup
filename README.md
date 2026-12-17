# PhotoDedup

Detector visual de fotos duplicadas pensado para **Ugreen NAS** y bibliotecas multi-dispositivo (PC, iPhone, Android, WhatsApp).

Funciona de dos maneras con el **mismo motor Rust y la misma interfaz**:
- **Modo Docker en tu Ugreen NAS (recomendado para máxima velocidad)**: lee directo de los discos del NAS sin pasar por SMB/Wi-Fi y se abre desde cualquier navegador en `http://<IP-DE-TU-NAS>:8484`.
- **App de escritorio (Tauri v2)**: para macOS (Apple Silicon + Intel), Windows y Linux.

---

## Instalación rápida en Ugreen NAS (Docker)

### Opción A — Por SSH en el Ugreen NAS (3 comandos)

```bash
git clone https://github.com/richardogcc/photodedup.git
cd photodedup
cp .env.example .env
# Edita .env si tu carpeta de fotos está en otra ruta (por defecto /volume1/personal_folder/Photos)
docker compose up -d --build
```

Abre en tu navegador: **`http://<IP-DE-TU-NAS>:8484`**

### Opción B — Desde la app Docker de UGOS Pro (sin terminal)

1. Copia la carpeta del repo en tu NAS (por ejemplo en `/volume1/docker/photodedup`).
2. En **UGOS Pro → Docker → Proyecto → Crear**, apunta a esa carpeta para cargar `docker-compose.yml`.
3. Ajusta `PHOTOS_PATH` con la ruta real de tus fotos (ej. `/volume1/personal_folder/Photos`) y pulsa **Implementar**.
4. Abre **`http://<IP-DE-TU-NAS>:8484`** desde tu Mac, móvil o PC.

> La caché SQLite se guarda en el volumen persistente `photodedup_cache` (`/data`), y la cuarentena reversible se crea dentro de tus fotos en `_photodedup_quarantine/` (instantáneo al estar en el mismo volumen del NAS).

---

## Cómo funciona

1. **Motor Rust acelerado**:
   - **Recorrido paralelo (`jwalk`)**: explora carpetas y subcarpetas con 8 hilos en paralelo.
   - **Caché local en SQLite (WAL)**: guarda `(ruta, tamaño, fecha) → BLAKE3 + dHash + dimensiones` cada 150 fotos; si cancelas a medias o reescaneas, no recalcula lo ya procesado.
   - **3 modos de detección**:
     - **Exacto (BLAKE3)**: cascada `tamaño exacto → huella parcial 32 KB → BLAKE3 completo`.
     - **Mismo nombre**: instantáneo; detecta `HEIC ↔ JPG`, cambios de EXIF o sufijos `(1)` / `_copia`.
     - **Visual (dHash perceptual)**: lee la **miniatura EXIF incrustada en los primeros 96 KB** (con corrección de orientación EXIF) y cae a decodificación completa solo cuando falta miniatura.
   - Ignora automáticamente `._*`, `.DS_Store`, `@eaDir`, `#recycle` y `_photodedup_quarantine`.

2. **Selección masiva por carpeta origen**:
   - Tema oscuro por defecto (con alternador claro/oscuro).
   - Alterna entre **Carpeta raíz** (dispositivo) o **Subcarpeta padre exacta**, ordena prioridad y aplica en 1 clic.
   - Reglas rápidas (**Mayor resolución/tamaño**, **Más antigua**, **Ruta más corta**) y filtro de **Cruces entre carpetas**.

3. **Cuarentena reversible**:
   - Nunca permite dejar un grupo con 0 copias conservadas.
   - Mueve los duplicados a `_photodedup_quarantine/<lote>/` con `manifest.json` para restaurar en 1 clic o vaciar definitivamente tras comprobar Ugreen Photos.

---

## App de escritorio (macOS / Windows / Linux)

Requisitos: **Node.js 20+**, **pnpm** y **Rust (`rustup`)** (en macOS también `xcode-select --install`).

```bash
pnpm install
pnpm tauri dev
```

### Compilar instalador universal macOS (Apple Silicon + Intel)

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm tauri build -- --target universal-apple-darwin
```

## Tests del motor Rust

```bash
cargo test --manifest-path crates/photodedup-core/Cargo.toml
```

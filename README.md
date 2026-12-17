# PhotoDedup

Detector visual de **fotos y vídeos duplicados** pensado para **Ugreen NAS** y bibliotecas multi-dispositivo (PC, móvil principal, móvil antiguo, Google Fotos, WhatsApp).

Funciona con el **mismo motor Rust y la misma interfaz oscura** tanto en **Docker directo en tu NAS** (máxima velocidad, `ffmpeg` integrado, reproductor de vídeo y caché SQLite persistente) como en **app de escritorio (Tauri v2)** para macOS, Windows y Linux.

---

## 1. Instalación rápida en Ugreen NAS (sin SSH y con actualización automática)

No necesitas arrastrar carpetas ni compilar nada en el NAS: la imagen ya viene precompilada en `ghcr.io/richardogcc/photodedup:latest` (con `ffmpeg` incluido) y el servicio `photodedup-updater` (Watchtower) la actualiza automáticamente cada 6 horas sin borrar tu caché SQLite.

1. Abre la app **Docker** en **UGOS Pro** → pestaña **Proyecto** → **Crear**.
2. Pon nombre `photodedup`, elige cualquier carpeta vacía para el proyecto (ej. `/volume1/docker/photodedup`) y pega este `docker-compose.yml` (cambiando `/home/Richardo/Photos` por tu carpeta real de fotos si es distinta):

```yaml
services:
  photodedup:
    image: ghcr.io/richardogcc/photodedup:latest
    container_name: photodedup
    restart: unless-stopped
    labels:
      - "com.centurylinklabs.watchtower.enable=true"
    ports:
      - "8484:8484"
    environment:
      - TZ=Europe/Madrid
      - PHOTOS_ROOT=/photos
      - CACHE_DIR=/data
    volumes:
      - /home/Richardo/Photos:/photos
      - photodedup_cache:/data

  photodedup-updater:
    image: containrrr/watchtower:latest
    container_name: photodedup-updater
    restart: unless-stopped
    environment:
      - DOCKER_API_VERSION=1.44
    volumes:
      - /var/run/docker.sock:/var/run/docker.sock
    command: --label-enable --cleanup --interval 21600

volumes:
  photodedup_cache:
```

3. Pulsa **Implementar**.
4. Abre en cualquier navegador de tu red local:

```text
http://<IP-DE-TU-NAS>:8484
```

> **¿Cómo saber la ruta exacta de tus fotos en UGOS Pro?**  
> Abre la app **Files**, haz clic derecho sobre tu carpeta `Photos` → **Properties** y pulsa el icono de copiar junto a **Location** (para *Personal Folder* suele ser `/home/<tu_usuario>/Photos`; para *Shared Folder* suele ser `/volume1/<carpeta>/...`).

> **Nota sobre la primera descarga desde GHCR**: si tu repositorio es público pero el paquete aparece como privado en GitHub, entra una vez en GitHub → tu perfil → **Packages** → `photodedup` → **Package settings** → **Change visibility → Public**.

---

## 2. Tutorial paso a paso: cómo limpiar fotos y vídeos duplicados sin miedo

*(También tienes esta guía integrada en todo momento pulsando el botón **Guía** arriba a la derecha de la aplicación).*

### Selector de contenido: `Fotos | Vídeos | Todo`

En la barra superior (y en la pantalla de bienvenida) puedes elegir analizar solo **Fotos**, solo **Vídeos** (`MP4`, `MOV`, `M4V`, `MKV`, `AVI`, `3GP`, `WEBM`, `MTS`...) o **Todo** a la vez. Nunca se mezclan Live Photos (`IMG_100.jpg` + `IMG_100.mov`) porque fotos y vídeos siempre se agrupan por separado.

### Estrategia recomendada en 3 pasadas

Cuando mezclas archivos de varios orígenes (por ejemplo `GPhotos`, `MobileBackup`, `PC`, `WhatsApp`), lo más limpio y seguro es limpiar en este orden:

#### Pasada 1 — Modo **Exacto** (BLAKE3 bit a bit)
- Selecciona **`Exacto`** en la barra superior y pulsa **Escanear**.
- Encuentra copias **100% idénticas bit a bit** (tanto fotos como vídeos pesados, en pocos segundos gracias al filtro de tamaño + hash parcial). Cero riesgo de falsos positivos.
- Si sale a 0 pero tienes archivos repetidos, el cuadro de diagnóstico te avisará si hay coincidencias por **mismo nombre base** con distinto peso (muy típico por cambios de EXIF, `HEIC` vs `JPG`, o vídeos recomprimidos por Google Fotos).

#### Pasada 2 — Modo **Nombre** (instantáneo)
- Selecciona **`Nombre`** y pulsa **Escanear**.
- Agrupa en segundos archivos del mismo tipo que comparten nombre base ignorando la extensión y sufijos `(1)` o `_copia` (por ejemplo `VID_20250814.mp4` o `IMG_4821.HEIC` frente a `IMG_4821.JPG`).
- Ideal para limpiar bloques enormes entre `GPhotos ↔ MobileBackup` sin esperar a decodificar archivos.

#### Pasada 3 — Modo **Visual** (dHash + RGB + fotogramas clave)
- Selecciona **`Visual`** y pulsa **Escanear**.
- En **fotos**: usa miniaturas EXIF incrustadas (96 KB) + `dHash` + verificación de color RGB 16×16.
- En **vídeos**: usa `ffmpeg`/`ffprobe` (ya incluido en la imagen Docker) para extraer **3 fotogramas clave** (al 15%, 50% y 85% del vídeo) + verificación de color RGB y **duración compatible** (±2,5 s / 5%).
- El primer escaneo visual llena la caché SQLite; **todos los reescaneos posteriores tardan solo unos segundos** (y si cancelas a medias, se guarda todo lo ya analizado).
- Al hacer clic en cualquier vídeo en el inspector derecho, puedes **reproducirlo directamente con streaming HTTP `Range`** sin cargarlo en RAM.

---

### Cómo usar la selección masiva (panel izquierdo)

1. **Carpeta raíz vs Subcarpeta padre**:
   - Usa **Carpeta raíz** para priorizar por dispositivo completo (ej. `MobileBackup` > `GPhotos`).
   - Usa **Subcarpeta padre** si quieres priorizar álbumes o años concretos.
2. **Ordenar prioridad (`↑` / `↓`)**:
   - Sube al **nº 1** la carpeta que quieres conservar siempre como original.
   - Pulsa **"Aplicar orden de prioridad a todo"**: PhotoDedup marcará automáticamente para cuarentena todas las copias de carpetas inferiores en todos los grupos a la vez.
3. **Acciones rápidas por carpeta**:
   - **Conservar**: en los grupos donde aparezca esa carpeta, conserva su copia y descarta las demás.
   - **Descartar**: marca para cuarentena las copias de esa carpeta **solo cuando exista otra copia viva fuera de ella**.
4. **Reglas rápidas globales**:
   - **Conservar mayor resolución / tamaño**: perfecto en modo *Nombre* o *Visual* para quedarte siempre con la versión original sin comprimir frente a una copia de WhatsApp.
   - **Más antigua** / **Ruta más corta**.
5. **Cruces entre carpetas** (abajo a la izquierda):
   - Haz clic en `GPhotos ↔ MobileBackup` para ver solo los duplicados entre esas dos carpetas, o en `GPhotos (internos)` para limpiar duplicados dentro de una misma carpeta.

---

### Revisar en el inspector derecho y mover a cuarentena

- Al seleccionar cualquier grupo en la lista central, el **inspector derecho** te muestra la vista previa ampliada (ya orientada por EXIF), resolución, peso exacto de cada archivo y su ruta completa.
- Si quieres ajustar un grupo concreto a mano, pulsa **Quedarme esta** o **Descartar**.
- **Seguro anti-borrado**: la app **nunca te deja mover a cuarentena todas las copias** de un grupo; siempre obliga a conservar al menos 1 copia.
- Pulsa **"Mover a cuarentena"** en la barra inferior:
  - Los archivos **NO se borran**: se mueven al instante a `_photodedup_quarantine/lote_.../ ` junto con un `manifest.json`.
  - Desde el botón **Cuarentena** (arriba a la derecha) puedes:
    - **Restaurar todo** (devuelve cada archivo exactamente a su carpeta original en 1 clic).
    - **Vaciar** (con doble confirmación) una vez compruebes en **Ugreen Photos** que tu biblioteca está perfecta y quieras liberar definitivamente esos GB.

---

## 3. App de escritorio (macOS / Windows / Linux)

Si prefieres ejecutar la aplicación nativa en tu ordenador:

- Requisitos: **Node.js 20+**, **pnpm** y **Rust (`rustup`)** (en macOS también `xcode-select --install`).

```bash
git clone https://github.com/richardogcc/photodedup.git
cd photodedup
pnpm install
pnpm tauri dev
```

### Compilar instalador universal macOS (Apple Silicon + Intel)

```bash
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm tauri build -- --target universal-apple-darwin
```

### Compilar Docker desde código local (opcional)

```bash
docker compose -f docker-compose.local.yml up -d --build
```

## Tests del motor Rust

```bash
cargo test --manifest-path crates/photodedup-core/Cargo.toml
```

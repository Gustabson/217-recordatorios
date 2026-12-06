# 217 — Recordatorios

App de recordatorios (gastos con vencimiento, bingos y datos de tus dos agencias).
Funciona en PC y celular, se instala como app y sincroniza sus datos con tu GitHub.

**Qué incluye:** gastos mensuales con vencimiento, referencias copiables (DNI, N.º de cliente), pago por mes con
historial, recaudación de dos agencias, control de bingos (lo que hay que devolver se calcula solo) y un
panel "Próximos" con lo que vence en los próximos 7 días.

---

## Cómo ponerla online (una sola vez, ~15 minutos)

### 1. Subir los archivos a GitHub
1. Entrá a <https://github.com> → **New repository**.
2. Nombre: `217-recordatorios` · dejalo **Public** · **Create repository**.
3. En la página del repositorio vacío tocá **uploading an existing file**.
4. Descomprimí este zip en tu PC y **arrastrá todo el contenido de la carpeta** (archivos y las carpetas
   `.github` y `scripts`) a la ventana del navegador. No arrastres el zip.
5. Abajo, **Commit changes**.

> Si no ves la carpeta `.github` al arrastrar, activá "Elementos ocultos" en el Explorador de Windows
> (pestaña Vista) y repetí. Sin esa carpeta todo funciona igual, salvo los avisos diarios opcionales.

### 2. Activar la página (GitHub Pages)
1. En el repositorio: **Settings → Pages**.
2. En *Build and deployment* elegí **Deploy from a branch**, rama **main**, carpeta **/ (root)** → **Save**.
3. Esperá 1–2 minutos. Tu app queda en: `https://TU-USUARIO.github.io/217-recordatorios/`

### 3. Crear el token (permite que la app guarde tus datos en tu repositorio)
1. GitHub → tu foto → **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**.
2. Nombre: `217-recordatorios`. Vencimiento: el más largo que te deje (cuando venza, creás otro y lo pegás de nuevo).
3. **Repository access → Only select repositories** → elegí `217-recordatorios`.
4. **Permissions → Repository permissions → Contents → Read and write**.
5. **Generate token** y copialo (empieza con `github_pat_`). GitHub lo muestra una sola vez.

### 4. Instalar y conectar
**En el celular (Android, Chrome):** abrí la dirección de tu app → menú ⋮ → **Instalar app** (o *Agregar a la
pantalla principal*). Después abrila desde el ícono.
**En la PC (Chrome o Edge):** abrí la dirección → ícono de instalar en la barra de direcciones (o el botón
**Instalar app** de la propia app).

En cada dispositivo: tocá el botón **Sin sincronizar** (arriba a la derecha) → pegá `tu-usuario/217-recordatorios` y el token → **Conectar**.
- En el **primer dispositivo** (el que ya tiene tus datos) se suben solos.
- En el **segundo**, la app avisa que ya hay datos en GitHub: elegí **Usar los datos de GitHub**.

Desde ahí es automático: cada cambio se sube en unos segundos y al abrir la app se baja lo último.

---

## Avisos

**Al abrir la app (listo para usar):** en el botón de sincronización → **Activar avisos**. Una vez por día,
al abrir la app, muestra una notificación con lo vencido y lo que vence en los próximos 3 días.

**Aviso diario aunque no abras la app (opcional, gratis):** GitHub revisa tus datos cada mañana (8:00) y te
manda una notificación al celular usando la app gratuita **ntfy**.
1. Instalá **ntfy** desde Play Store y tocá **+** para suscribirte a un tema con un nombre largo y difícil de
   adivinar, por ejemplo `217-recordatorios-k7x2q9r4m8` (inventá el tuyo; quien conozca el nombre puede leer los avisos).
2. En tu repositorio: **Settings → Secrets and variables → Actions → New repository secret**.
   Nombre: `NTFY_TOPIC` · Valor: el tema que elegiste.
3. Probalo: pestaña **Actions → Avisos diarios → Run workflow**. Si hay algo por vencer, te llega en segundos.

Los avisos incluyen nombres de gastos pero no importes. Para cambiar los 3 días de anticipación, editá
`DIAS_AVISO` en `.github/workflows/avisos.yml` (agregá `DIAS_AVISO: 5` bajo `env:`).

---

## Cómo funciona la sincronización
- Cada dispositivo guarda todo localmente, así que la app **funciona sin internet**; lo pendiente se sube al volver la conexión.
- Los datos viven en el archivo `datos.json` de una rama aparte llamada `datos` (la crea la app sola). Así
  tus ediciones no vuelven a publicar la página cada vez.
- Si cambiás datos en dos dispositivos sin que se hayan sincronizado, la app **no mezcla en silencio**: te muestra
  una pantalla para elegir con cuáles quedarte. Antes de elegir podés descargar un respaldo.
- El token se guarda solo en cada dispositivo. No entra en los respaldos ni se sube a GitHub.
- **Desconectar** (en el mismo botón) quita el token de ese dispositivo y no borra tus datos.

## Privacidad
El repositorio es público, así que `datos.json` (rama `datos`) y los datos iniciales que vienen en `app.js`
(recaudación de las agencias cargada del Excel) los puede leer cualquiera que conozca la dirección. Si
algún día querés cerrarlo: Settings → General → **Change visibility** (las páginas gratis dejan de funcionar con
repositorios privados) o borrá el repositorio.

## Problemas comunes
| Pasa esto | Qué hacer |
|---|---|
| "El token no es válido o venció" | Creá un token nuevo (paso 3) y pegalo en **Conectar**. |
| "No se encontró el repositorio" | Revisá `usuario/nombre` y que el token tenga acceso a ese repositorio. |
| "El token puede leer pero no escribir" | En el token, Contents debe ser **Read and write**. |
| Cambié algo y sigue en "Cambios pendientes" | Sin internet. Se sube solo al volver la conexión. |
| No veo la versión nueva de la app | Cerrala por completo y abrila de nuevo (se actualiza sola al tener internet). |
| Los avisos de ntfy no llegan | Corré el workflow a mano (Actions) y mirá el registro; revisá que el tema sea idéntico en la app ntfy y en el secreto. |

## Actualizar la app más adelante
Subí los archivos nuevos al repositorio (Add file → Upload files) y GitHub Pages republica solo.
Tus datos están en otra rama, así que nunca se pisan.

## Uso local en la PC (opcional, sin internet)
`Abrir Mi Orden.bat` levanta la app en `http://127.0.0.1:4173` (necesita Node.js). Para el día a día
conviene la versión instalada desde GitHub Pages.

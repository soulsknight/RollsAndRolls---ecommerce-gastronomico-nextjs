# Guía de Instalación Dedicada (Cliente Único)

Esta guía describe cómo instalar la plataforma de e-commerce gastronómico en la **infraestructura propia del cliente** (un solo local o marca por instancia). El cliente crea y paga directamente sus cuentas; el instalador configura la plataforma, aplica las migraciones y entrega el local operativo.

---

## 1. Cuentas que crea el cliente y datos a entregar

El cliente es dueño de sus cuentas, su dominio y sus datos. Antes de comenzar, debe crear las siguientes cuentas y entregar los datos indicados por un canal seguro (nunca por correo en texto plano ni en archivos dentro del repositorio):

| Servicio | Para qué sirve | Qué crea el cliente | Qué entrega al instalador |
|---|---|---|---|
| **Dominio (NIC Chile u otro registrador)** | Dirección web de la tienda (ej. `milocal.cl`) | Compra del dominio y acceso al panel DNS | Dominio elegido y acceso temporal al DNS (o disponibilidad para cargar registros A/CNAME/TXT) |
| **Supabase** | Base de datos PostgreSQL y almacenamiento de imágenes | Cuenta y proyecto nuevo en región **South America (São Paulo, `sa-east-1`)** | `DATABASE_URL` (pooler puerto `6543`), `DIRECT_URL` (directa puerto `5432`), `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` |
| **Railway** | Servidor backend (API y pedidos) | Cuenta y proyecto conectado al repositorio (o invitación al instalador) | Acceso de colaborador al proyecto Railway |
| **Vercel** | Sitio web y panel administrativo (Next.js) | Cuenta y proyecto conectado al repositorio (o invitación al instalador) | Acceso de colaborador al proyecto Vercel |
| **Mercado Pago y/o Transbank** | Cobro online con tarjetas | Cuenta comercio verificada | Credenciales de pruebas (sandbox) primero; luego credenciales de producción (`Access Token` + `Webhook Secret` en MP; `Commerce Code` + `API Key` en Transbank) |
| **Google Cloud (Maps + OAuth opcional)** | Cálculo de distancia de delivery, autocompletado de direcciones y login con Google | Proyecto con facturación activa para Maps Platform | `GOOGLE_MAPS_SERVER_KEY`, `GOOGLE_MAPS_PUBLIC_KEY` y (opcional) `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` |
| **Resend o SMTP (ej. correo corporativo)** | Correos de confirmación de pedido y recuperación de contraseña | Cuenta en Resend (recomendado) o casilla SMTP | `RESEND_API_KEY` (y verificación DNS del dominio) o credenciales SMTP |
| **Cloudflare Turnstile** | Protección anti-bot en login y formularios | Sitio gratuito en Cloudflare Turnstile con el dominio del cliente | `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` |
| **Proveedor DTE SII (opcional, Plan PRO)** | Emisión de boletas/facturas electrónicas | Cuenta en OpenFactura, SimpleAPI o LibreDTE con certificado digital y CAF vigentes | API Key y datos tributarios del emisor (RUT, razón social, giro, ACTECO, dirección, comuna, sucursal SII) |

---

## 2. Orden de instalación

Sigue este orden para evitar dependencias circulares entre servicios:

1. **Base de datos y Storage (Supabase)**
2. **Instalación inicial de esquema y tenant (`npm run install:dedicated`)**
3. **Backend en Railway (modo `dedicated`)**
4. **Frontend en Vercel**
5. **Dominio propio, DNS y cookies compartidas**
6. **Pasarelas de pago, Google Maps, correo, Turnstile y DTE opcional**
7. **Verificación final y Checklist Go/No-Go**

---

## 3. Paso a paso

### Paso 1: Base de datos y Storage en Supabase
1. Crea un proyecto en Supabase en región **`sa-east-1` (São Paulo)** y guarda la contraseña de PostgreSQL en un gestor de contraseñas.
2. En **Project Settings → Database → Connection string**, obtén dos cadenas:
   - **Transaction pooler (puerto `6543`)** → se usará como `DATABASE_URL` (agregar `?pgbouncer=true&connection_limit=10&pool_timeout=15&connect_timeout=10`).
   - **Direct connection (puerto `5432`)** → se usará como `DIRECT_URL` (requerida por Prisma para ejecutar migraciones).
3. En **Storage**, crea los buckets:
   - `catalog-media` (público, para fotos de productos y branding).
   - `private-dte` (privado, solo si el cliente emitirá boletas/facturas electrónicas).
4. En **Project Settings → API**, anota `Project URL` (`SUPABASE_URL`) y `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`).

> **Advertencia importante sobre el plan gratuito de Supabase:** los proyectos en el plan Free **se pausan automáticamente tras 7 días de inactividad**, dejando la tienda y el panel fuera de línea hasta reactivarlos manualmente. Para un local en operación comercial se recomienda contratar **Supabase Pro** o, si el cliente decide quedarse en Free bajo su responsabilidad, acordar un mecanismo de *keep-alive* periódico (por ejemplo un ping diario a `/api/health` + consulta liviana) dejando constancia del riesgo de interrupción.

### Paso 2: Migraciones y aprovisionamiento inicial (`install:dedicated`)
Desde una máquina segura del instalador (con Node.js 20+ y las variables `DATABASE_URL` y `DIRECT_URL` cargadas en `backend/.env` apuntando **exclusivamente** al proyecto del cliente):

1. Primero ejecuta una simulación sin escribir nada (`--dry-run`) para confirmar el host destino y validar todos los parámetros:

```bash
cd backend
npm ci
npm run install:dedicated -- --dry-run \
  --slug mi-local \
  --name "Mi Local" \
  --plan BASE \
  --domain milocal.cl \
  --admin-email dueno@milocal.cl \
  --admin-first-name "Nombre" \
  --admin-last-name "Apellido" \
  --branch-name "Casa Matriz" \
  --branch-address "Av. Principal 123" \
  --branch-commune "Rancagua" \
  --branch-phone "+56 9 1111 1111" \
  --branch-whatsapp "+56 9 1111 1111"
```

2. Verifica en la salida que **Destino de base de datos** corresponda al proyecto del cliente y que el comando termine con código `0`.
3. Ejecuta el mismo comando **sin `--dry-run`**. Esto aplica `npx prisma migrate deploy`, valida que la base tenga como máximo 1 tenant (limpiando automáticamente el registro vacío residual de la migración inicial M1 si la base estaba virgen; si ya tiene datos reales, aborta) y crea `Tenant`, `TenantDomain`, `TenantSettings` (catálogo vacío), la primera `Branch` y el primer `TENANT_ADMIN`.
4. **Guarda la contraseña temporal** que se imprime en consola: **se muestra una sola vez** y el sistema exigirá cambiarla en el primer ingreso.
   - Si el administrador pierde esa contraseña antes de ingresar por primera vez, puedes regenerarla con:
     ```bash
     npm run provision:tenant -- --reset-admin-password --slug mi-local --admin-email dueno@milocal.cl
     ```
   - Códigos de salida de `install:dedicated`: `0` éxito (o tenant ya existente idéntico), `1` error de datos/conflicto o base con más de un tenant, `2` error de conexión, migración o BD.

### Paso 3: Backend en Railway
1. Crea un servicio en Railway conectado al repositorio del cliente.
2. Configura:
   - **Root Directory:** `backend`
   - **Build Command:** `npm ci && npx prisma generate`
   - **Start Command:** `npm start`
   - **Healthcheck Path:** `/api/health` (debe responder HTTP `200` con `{"ok": true, "service": "Store API", ...}`).
3. Carga las variables de entorno de la sección 4 (tabla de Backend), asegurando:
   - `NODE_ENV=production`
   - `DEPLOYMENT_MODE=dedicated`
   - `DEFAULT_TENANT_SLUG=<slug usado en el Paso 2>`
   - `JWT_SECRET` y `TENANT_SECRETS_KEY` generados con `openssl rand -hex 32` (valores distintos entre sí).
4. Al desplegar, revisa los logs de arranque: el servidor valida automáticamente la configuración dedicada y **aborta** si falta `DEFAULT_TENANT_SLUG`, si el tenant no existe, si hay más de un tenant o si `ALLOWED_ORIGINS` contiene comodines `*`.

### Paso 4: Frontend en Vercel
1. Crea un proyecto en Vercel conectado al repositorio.
2. Configura:
   - **Root Directory:** `frontend-next`
   - **Framework Preset:** Next.js
3. Carga las variables de entorno de la sección 4 (tabla de Frontend):
   - `BACKEND_INTERNAL_URL`: URL del servicio en Railway (sin barra final, ej. `https://api.milocal.cl`). Next.js usa esta variable en `next.config.ts` para el rewrite `/api/:path*` → `${BACKEND_INTERNAL_URL}/api/:path*` y para el SSR del bootstrap.
   - `NEXT_PUBLIC_API_BASE_URL=/api`
4. Despliega y comprueba que la portada cargue los datos del local.

### Paso 5: Dominio propio, `TenantDomain` y cookies de tiempo real
1. **Registro de dominio (`TenantDomain` obligatorio):** aunque en modo `dedicated` el backend no usa el `Host` para elegir el tenant, los flujos de **Google OAuth (`returnOrigin`)** y las **URLs de retorno de pago** se validan contra `TenantDomain`. Por eso el dominio público del cliente (ej. `milocal.cl`) debe quedar registrado en el aprovisionamiento (`--domain milocal.cl`). Si además el cliente usa `www.milocal.cl`, agrégalo en `ALLOWED_ORIGINS` (como `https://www.milocal.cl`) y configura la redirección canónica en Vercel.
2. **DNS recomendado (dominio compartido para tiempo real en Kanban/KDS):**
   - `milocal.cl` (y `www.milocal.cl`) → apuntan a **Vercel** (frontend).
   - `api.milocal.cl` (CNAME) → apunta a **Railway** (backend).
3. **Cookies y stream SSE en tiempo real:**
   - **Si frontend y backend comparten dominio raíz** (ej. `milocal.cl` y `api.milocal.cl`):
     - En Railway define `COOKIE_DOMAIN=.milocal.cl` (el servidor valida al arrancar que sea sufijo de `FRONTEND_URL` y `BACKEND_URL`).
     - En Vercel define `NEXT_PUBLIC_ORDER_STREAM_BASE_URL=https://api.milocal.cl/api`.
     - Así el navegador envía la cookie de sesión directo al backend y el Kanban/KDS recibe pedidos en tiempo real sin que el proxy de Vercel corte la conexión.
   - **Si frontend y backend NO comparten dominio raíz** (ej. `.vercel.app` y `.up.railway.app`, o dominios distintos):
     - Deja `COOKIE_DOMAIN` y `NEXT_PUBLIC_ORDER_STREAM_BASE_URL` **vacías**.
     - Toda la tienda y el panel administrativo funcionan con normalidad a través del proxy `/api`, pero **no habrá stream SSE directo**: el Kanban y KDS mostrarán el modo respaldo y se actualizarán automáticamente cada **15 segundos**.

### Paso 6: Pasarelas, Google Maps, Correo y DTE opcional
1. **Pasarelas de pago:** configura Mercado Pago y/o Transbank desde el panel administrativo (**Integraciones**, cifradas en BD con `TENANT_SECRETS_KEY`) o como variables de entorno. Prueba primero en **Sandbox / Integración** y solo pasa a producción cuando el flujo completo (pago aprobado, rechazado y webhook) esté verificado.
   - URL de webhook de Mercado Pago: `https://<tu-backend>/api/payments/mercadopago/webhook/<tenantId>`.
2. **Google Maps:** habilita *Routes API*, *Maps JavaScript API* y *Places API* en el proyecto del cliente. Restringe `GOOGLE_MAPS_PUBLIC_KEY` por HTTP referer (`https://milocal.cl/*`) y deja `GOOGLE_MAPS_SERVER_KEY` sin restricción de referer (restringida por API).
3. **Correo transaccional:** en Resend verifica el dominio del cliente (registros SPF/DKIM en DNS) y configura `RESEND_API_KEY`, `EMAIL_FROM` y `EMAIL_REPLY_TO`. Como alternativa, configura SMTP.
4. **DTE SII (opcional, Plan PRO):** activa `plan=PRO` y configura las credenciales de OpenFactura, SimpleAPI o LibreDTE primero en `sandbox` y luego en `production` con el certificado digital y CAF vigentes del cliente.

---

## 4. Variables de entorno (referencia neutra)

### Backend (`backend/.env` / Railway)

| Variable | Obligatoria | Ejemplo neutro | Descripción |
|---|---|---|---|
| `NODE_ENV` | Sí | `production` | Activa cookies `Secure`, CORS estricto y chequeo de secretos |
| `PORT` | Railway la inyecta | `3000` | Puerto HTTP del servidor Express |
| `DEPLOYMENT_MODE` | Sí | `dedicated` | Fija instalación de cliente único y desactiva `/api/platform/*` |
| `DEFAULT_TENANT_SLUG` | Sí | `mi-local` | Slug creado por `install:dedicated` |
| `FRONTEND_URL` | Sí | `https://milocal.cl` | Origen exacto del frontend (CORS y enlaces) |
| `BACKEND_URL` | Sí | `https://api.milocal.cl` | Origen exacto del backend (CORS y callbacks) |
| `ALLOWED_ORIGINS` | Opcional | `https://www.milocal.cl` | Orígenes exactos extra separados por coma (sin `*`) |
| `DATABASE_URL` | Sí | `postgresql://postgres.[REF]:[PASS]@...pooler.supabase.com:6543/postgres?pgbouncer=true&connection_limit=10&pool_timeout=15&connect_timeout=10` | Conexión con pooler usada en runtime |
| `DIRECT_URL` | Sí | `postgresql://postgres.[REF]:[PASS]@...supabase.com:5432/postgres` | Conexión directa para `prisma migrate deploy` |
| `JWT_SECRET` | Sí | `<64 hex aleatorios>` | Firma HS256 de cookies de sesión |
| `TENANT_SECRETS_KEY` | Sí (si usa bóveda) | `<64 hex aleatorios>` | Llave maestra AES-256-GCM para integraciones por tenant |
| `COOKIE_DOMAIN` | Opcional | `.milocal.cl` | Solo si frontend y backend comparten dominio y se usa stream directo |
| `SUPABASE_URL` | Sí (Storage) | `https://tuproyecto.supabase.co` | URL del proyecto Supabase del cliente |
| `SUPABASE_SERVICE_ROLE_KEY` | Sí (Storage) | `eyJ...` | Llave service role para subir imágenes/DTE |
| `SUPABASE_STORAGE_BUCKET` | Opcional | `catalog-media` | Bucket público de catálogo |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | Recomendada | `0x4AAA...` | Cloudflare Turnstile para login admin y formularios |
| `GOOGLE_MAPS_SERVER_KEY` / `GOOGLE_MAPS_PUBLIC_KEY` | Si usa delivery | `AIza...` | Cálculo de distancia y autocompletado |
| `RESEND_API_KEY` / `EMAIL_FROM` / `EMAIL_REPLY_TO` | Recomendada | `re_...` / `Mi Local <pedidos@milocal.cl>` | Correos transaccionales |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Opcional | `...apps.googleusercontent.com` | Login con Google para clientes |

Ver el listado completo y comentado en `backend/.env.example`.

### Frontend (`frontend-next/.env.local` / Vercel)

| Variable | Obligatoria | Ejemplo neutro | Descripción |
|---|---|---|---|
| `BACKEND_INTERNAL_URL` | Sí | `https://api.milocal.cl` | URL del backend para SSR y rewrite `/api/:path*` (sin barra final) |
| `NEXT_PUBLIC_API_BASE_URL` | Sí | `/api` | Mantener `/api` para operar bajo el mismo origen |
| `NEXT_PUBLIC_ORDER_STREAM_BASE_URL` | Opcional | `https://api.milocal.cl/api` | Solo si comparte dominio con `COOKIE_DOMAIN`; vacía = respaldo cada 15 s |

Ver `frontend-next/.env.example`.

---

## 5. Respaldos y propiedad de los datos

- **Propiedad:** todos los datos (pedidos, clientes, catálogo, auditoría y archivos multimedia) residen en la cuenta de Supabase del cliente y le pertenecen íntegramente.
- **Respaldos en Supabase:**
  - En plan **Pro**, Supabase ejecuta respaldos diarios automáticos (7 días de retención) y ofrece *Point-in-Time Recovery* opcional.
  - En plan **Free**, no hay respaldos automáticos gestionados: el cliente o el soporte debe realizar respaldos manuales periódicos antes de cambios mayores usando `DIRECT_URL`:
    ```bash
    pg_dump "$DIRECT_URL" --format=custom --no-owner --no-privileges -f "backup_$(date +%Y%m%d).dump"
    ```
- Guarda los respaldos fuera del repositorio y nunca los subas a git.

---

## 6. Actualización por versión y rollback

Cada actualización a un cliente dedicado se hace sobre una versión etiquetada (`git tag`), nunca desde una rama de trabajo inestable.

### Procedimiento de actualización
1. **Respaldo previo:** toma un respaldo de la base de datos del cliente (`pg_dump` o snapshot en Supabase).
2. **Revisar notas de la versión:** confirma si el nuevo tag (ej. `v2.1.0`) agrega variables de entorno nuevas o migraciones de Prisma.
3. **Aplicar migraciones:** antes o durante el despliegue del backend, ejecuta contra la base del cliente:
   ```bash
   cd backend
   npx prisma migrate deploy
   ```
4. **Desplegar backend (Railway) y frontend (Vercel)** apuntando al nuevo `git tag`.
5. **Validar:** comprueba `/api/health`, carga de portada, inicio de sesión en `/admin` y creación de un pedido de prueba (o consulta de pedidos existentes).

### Plan de rollback
- **Solo código (sin migración destructiva):** vuelve al despliegue anterior en Railway y Vercel (o redeploy del `git tag` previo).
- **Con migración fallida o incompatible:**
  1. Pausa la tienda o detén el servicio en Railway.
  2. Restaura el respaldo tomado en el paso 1 sobre la base del cliente (`pg_restore`).
  3. Redespliega el `git tag` anterior en Railway y Vercel.
  4. Verifica `/api/health` y la integridad de los últimos pedidos antes de reabrir.

---

## 7. Checklist Go / No-Go (Salida a Producción)

Usa este dictamen antes de entregar el local al cliente:
- **LISTO:** todos los bloques críticos (A, B, C y D) aprobados.
- **CONDICIONADO:** solo observaciones menores no bloqueantes (ej. sin dominio compartido → Kanban en respaldo 15 s aceptado por el cliente).
- **BLOQUEADO:** cualquier fallo en pagos, permisos, seguridad, datos de prueba o contraseña temporal sin cambiar.

### A. Acceso inicial, seguridad y entorno
- [ ] `GET /api/health` responde `200 OK` con nombre neutro (`Store API`).
- [ ] `GET /api/platform/me` responde `404` (backoffice de plataforma desactivado).
- [ ] Primer ingreso del dueño en `/admin/login` con la contraseña temporal abre el modal obligatorio y bloquea el panel (`403 PASSWORD_CHANGE_REQUIRED`) hasta definir la nueva contraseña.
- [ ] Tras cambiar la contraseña, la sesión anterior queda revocada y el nuevo ingreso funciona con normalidad.
- [ ] `DEPLOYMENT_MODE=dedicated`, `NODE_ENV=production`, `JWT_SECRET` y `TENANT_SECRETS_KEY` únicos y seguros.
- [ ] CORS rechaza orígenes no autorizados (sin `*.vercel.app` ni comodines `*` en `ALLOWED_ORIGINS`).
- [ ] Sin credenciales de sandbox ni datos ficticios activos en producción.
- [ ] Si se usa stream directo, `COOKIE_DOMAIN` y `NEXT_PUBLIC_ORDER_STREAM_BASE_URL` configurados y el indicador del Kanban muestra conexión en vivo; si no, el cliente conoce que opera en respaldo cada 15 s.

### B. Flujos críticos de compra y pagos
- [ ] Catálogo cargado (categorías, productos, precios en CLP e imágenes desde Storage).
- [ ] Carrito y checkout completos (retiro en local y delivery con cálculo de dirección/radio).
- [ ] Pagos verificados primero en **Sandbox** (aprobado y rechazado) y luego con una compra real de monto mínimo en **Producción** (Mercado Pago y/o Transbank) verificando que el pedido cambia a pagado y no duplica ante webhooks repetidos.
- [ ] Correo de confirmación de pedido llega al cliente sin caer en error de remitente.
- [ ] Si contrató DTE (Plan PRO), emisión de documento en sandbox y verificación de datos tributarios del emisor en producción.

### C. Operación en local y comanda térmica
- [ ] Cambio de estados en Kanban/KDS y actualización visible para el cliente.
- [ ] Impresión de **comanda térmica 80 mm** probada en la impresora física del local (anchura, legibilidad y corte correctos).
- [ ] Roles de sucursal (`BRANCH_ADMIN` / `STAFF` / `KDS_OPERATOR`) probados si el local tendrá operadores adicionales.

### D. Responsive y respaldo
- [ ] Tienda y checkout revisados en **móvil real** (360–430 px) y **escritorio** sin desbordes horizontales ni botones tapados.
- [ ] Política de respaldos y riesgo de pausa de Supabase Free (si aplica) explicados y acordados con el cliente.
- [ ] Respaldo inicial tomado tras la carga del catálogo y procedimiento de rollback confirmado.

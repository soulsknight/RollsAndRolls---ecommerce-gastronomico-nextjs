# Guía de Seguridad, Activación y DNS para Correos Transaccionales (1010 Sushi Express)

Este documento resume la arquitectura aplicada en el backend (`backend/src/config/mailer.js`, `emailSecurity.js`, `turnstile.js`, `rateLimiter.js`, `emailDnsDiagnostics.js`) y detalla cómo activar los envíos reales y configurar SPF, DKIM y DMARC para el dominio `1010sushiexpress.cl`.

---

## 1. Activación rápida de envíos reales

El backend admite dos proveedores reales sin modificar código fuente (`backend/.env` o variables de entorno en Railway). Si ambos están vacíos o con placeholders (`re_...`, `tudominio.cl`), el servidor protege la respuesta HTTP, registra `[EMAIL SIMULADO - SIN ENVIO REAL]` y reporta `emailSent: false` al panel administrativo.

### Opción A — Recomendada para producción: Resend + Dominio propio (`1010sushiexpress.cl`)
1. Crea una cuenta en Resend y valida el dominio `1010sushiexpress.cl` agregando sus registros DNS (ver sección 3).
2. Configura en `backend/.env` (o Railway Variables):
   - `RESEND_API_KEY="re_xxxxxxxxxxxxxxxxx"`
   - `EMAIL_FROM="1010 Sushi Express <pedidos@1010sushiexpress.cl>"`
   - `EMAIL_REPLY_TO="contacto@1010sushiexpress.cl"`
   - `EMAIL_DOMAIN="1010sushiexpress.cl"`

### Opción B — Activación inmediata en desarrollo/pruebas: Gmail SMTP con Contraseña de Aplicación
Si aún no terminas de delegar DNS del dominio propio, puedes enviar correos reales a cualquier cliente desde una cuenta Gmail operativa:
1. Activa la verificación en dos pasos en la cuenta Google de la tienda y genera una **Contraseña de Aplicación** de 16 caracteres.
2. Deja `RESEND_API_KEY=""` (o bórrala si sigue en `re_...`) y completa en `backend/.env`:
   - `SMTP_HOST="smtp.gmail.com"`
   - `SMTP_PORT="465"`
   - `SMTP_SECURE="true"`
   - `SMTP_USER="tucuenta1010@gmail.com"`
   - `SMTP_PASS="xxxx xxxx xxxx xxxx"`
   - `EMAIL_FROM="1010 Sushi Express <tucuenta1010@gmail.com>"`

---

## 2. Las 4 capas de seguridad implementadas en el backend

1. **Protección de credenciales y acceso**
   - Todas las llaves (`RESEND_API_KEY`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM`, `MP_WEBHOOK_SECRET`, `TURNSTILE_SECRET_KEY`) se leen exclusivamente desde `process.env` (`.env` está excluido en `.gitignore`).
   - Los endpoints de reenvío administrativo (`POST /api/orders/admin/:id/resend-email`) y prueba (`POST /api/admin/email/test`) requieren JWT HttpOnly válido (`verifySession`), rol (`requireAdmin` / `requireSuperAdmin`) y aislamiento estricto por sucursal (`enforcedBranchId`), enviando únicamente al correo registrado en la orden o en la sesión del administrador.
   - `POST /api/payments/mp/webhook` verifica firma criptográfica **HMAC-SHA256** (`x-signature`) en tiempo constante (`crypto.timingSafeEqual`) y frescura del timestamp `ts` (máximo 10 minutos para evitar ataques de repetición). En producción falla cerrado (`401`) si falta `MP_WEBHOOK_SECRET`.

2. **Prevención de abuso y spam**
   - Rate limiter aplicado a rutas críticas:
     - `POST /api/auth/register`: máximo **3** solicitudes cada **10 minutos** por IP y por correo destino.
     - `POST /api/auth/resend-verification`: máximo **3** solicitudes cada **10 minutos** por IP y por `userId`.
     - `POST /api/auth/login` y `POST /api/auth/admin-login`: máximo **10** intentos cada **15 minutos**.
     - `POST /api/orders/admin/:id/resend-email` y `POST /api/admin/email/test`: máximo **5** envíos cada **10 minutos** por operador.
   - Integración de **Cloudflare Turnstile** en el registro público de `perfil.html` verificada contra `challenges.cloudflare.com/turnstile/v0/siteverify` en `POST /api/auth/register`.
   - Validación estricta de formato de destinatarios (`validateAndNormalizeEmail`) rechazando direcciones inválidas, múltiples direcciones separadas por coma/punto y coma o dominios de ejemplo.

3. **Seguridad del contenido y datos**
   - Sanitización de cabeceras (`sanitizeEmailHeader`) eliminando `\r`, `\n`, `\0` y caracteres de control para bloquear **Email Header Injection**.
   - Escapado HTML (`escapeHtml`) y filtrado de URLs seguras (`http://`, `https://`, `cid:`) para todas las variables ingresadas por usuarios o clientes.
   - Verificación de correo con tokens aleatorios de 256 bits (`crypto.randomBytes(32)`), almacenados únicamente como hash **SHA-256** en PostgreSQL (`EmailVerificationToken`) o `memoryStore`, de **un solo uso** y con caducidad de **30 minutos**.
   - Ningún correo incluye contraseñas en texto plano ni números o datos completos de tarjetas.

4. **Autenticación del dominio (SPF / DKIM / DMARC)**
   - El panel de `SUPER_ADMIN` (`Configuración Local > Seguridad y Entregabilidad de Correos`) consulta en vivo mediante DNS los registros de `1010sushiexpress.cl`.

---

## 3. Registros DNS recomendados para `1010sushiexpress.cl`

Configura estos registros en el panel DNS donde administras `1010sushiexpress.cl` (por ejemplo Cloudflare o NIC.cl):

| Protocolo | Tipo | Host / Nombre | Valor recomendado | Notas operativas |
| :--- | :--- | :--- | :--- | :--- |
| **SPF (Raíz)** | `TXT` | `@` (`1010sushiexpress.cl`) | `v=spf1 include:_spf.google.com include:amazonses.com ~all` | Permite envío legítimo desde Google Workspace y Amazon SES / Resend. |
| **SPF (Bounce Resend)** | `TXT` | `send` (`send.1010sushiexpress.cl`) | `v=spf1 include:amazonses.com ~all` | Resend exige también un registro `MX` en `send` apuntando al feedback SMTP indicado en su panel Domains. |
| **DKIM (Resend)** | `TXT` | `resend._domainkey` | `p=<clave_rsa_publica_generada_en_resend>` | Copia el valor literal entregado en el dashboard de Resend para tu dominio. |
| **DKIM (Google Workspace)** | `TXT` | `google._domainkey` | `v=DKIM1; k=rsa; p=<clave_google_workspace>` | Solo si también envías correos corporativos desde Gmail/Workspace. |
| **DMARC (Fase 1 - 7 días)** | `TXT` | `_dmarc` (`_dmarc.1010sushiexpress.cl`) | `v=DMARC1; p=quarantine; rua=mailto:seguridad@1010sushiexpress.cl; adkim=s; aspf=s; pct=100` | Envía fallos a spam/cuarentena mientras validas reportes RUA. |
| **DMARC (Fase 2 - Estricto)** | `TXT` | `_dmarc` (`_dmarc.1010sushiexpress.cl`) | `v=DMARC1; p=reject; rua=mailto:seguridad@1010sushiexpress.cl; adkim=s; aspf=s; pct=100` | Una vez confirmados SPF y DKIM alineados, rechaza cualquier suplantación. |

> Si usas subdominio dedicado para correo transaccional (por ejemplo `mail.1010sushiexpress.cl` o `pedidos.1010sushiexpress.cl`), ajusta `EMAIL_DOMAIN` al subdominio verificado en Resend para aislar la reputación del dominio principal.

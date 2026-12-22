# Rolls & Rolls — Plataforma E-Commerce Gastronómica Full-Stack

Plataforma full-stack de e-commerce, delivery y operación gastronómica desarrollada para el mercado chileno (precios en CLP, validación de RUT/teléfono y pasarelas de pago locales). Incluye storefront multi-idioma, checkout con cálculo de envío por distancia, seguimiento de pedidos en tiempo real y un panel administrativo completo con Kanban, KDS de cocina, ventas manuales y analíticas.

---

## Arquitectura general

```text
RollsAndRolls/
├── frontend-next/          # Next.js 15 (App Router, React 19, TypeScript, Tailwind CSS v4)
│   ├── public/assets/      # Imágenes de catálogo y branding
│   └── src/
│       ├── app/
│       │   ├── (storefront)/  # Tienda: catálogo, checkout, pedidos, locales, perfil, faq, contacto
│       │   └── admin/         # Panel operativo: kanban, kds, productos, cupones, clientes,
│       │                      # sucursales, historial, ventas-manuales, analiticas, configuracion
│       ├── components/        # Componentes de UI desacoplados
│       └── i18n/              # Diccionarios multi-idioma (es, en, pt, ht)
├── backend/                # API REST en Express 4 + TypeScript (tsx) + Prisma 5 (PostgreSQL)
│   ├── prisma/             # Esquema relacional, migraciones y seed
│   ├── scripts/            # Aprovisionamiento e instalación dedicada
│   └── src/modules/        # Módulos por dominio: admin, auth, branches, catalog, loyalty,
│                           # orders, payments, support, tenants
└── docs/
    └── INSTALACION_DEDICADA.md  # Guía de aprovisionamiento y despliegue dedicado
```

### Stack tecnológico

- **Frontend:** Next.js 15 (`App Router` + Turbopack), React 19, TypeScript 5, Tailwind CSS v4, Lucide React.
- **Backend:** Node.js, Express 4, TypeScript (`tsx`), Zod, Helmet, CORS con allowlist estricta.
- **Base de datos y ORM:** PostgreSQL (Supabase) con Prisma ORM 5.
- **Pagos (Chile):** Mercado Pago Checkout Pro y Transbank Webpay Plus.
- **Autenticación y seguridad:** JWT en cookies `HttpOnly`, Google OAuth2, protección CSRF, bcryptjs, Cloudflare Turnstile y validación de entrada con Zod.
- **Tiempo real y logística:** Server-Sent Events (SSE) para actualización de pedidos en vivo y cálculo de tarifa de delivery con Google Routes API (con fallback Haversine).
- **Notificaciones:** Resend / Nodemailer (SMTP).
- **Pruebas:** Suite de pruebas unitarias e integración con el runner nativo de Node.js (`node:test` vía `tsx --test`).

---

## Funcionalidades principales

### Storefront (clientes)
- Catálogo gastronómico con soporte para modificadores/personalización de productos y carrito persistente.
- Selección de sucursal y cálculo de costo de delivery según distancia.
- Checkout con validación chilena, aplicación atómica de cupones y pagos en CLP mediante Mercado Pago y Transbank Webpay Plus.
- Seguimiento de estado del pedido, perfil de cliente e historial.
- Internacionalización en 4 idiomas: español (`es`), inglés (`en`), portugués (`pt`) y creole haitiano (`ht`).

### Panel operativo y administración
- **Kanban de pedidos en tiempo real** conectado vía SSE (`GET /api/orders/admin/stream`).
- **KDS (Kitchen Display System)** para gestión de comandas en cocina.
- **Ventas manuales (POS)** para toma de pedidos en local o teléfono.
- Gestión de **productos**, **cupones**, **clientes**, **sucursales** y **configuración** general.
- **Historial de pedidos** y **analíticas** operativas.

### Decisiones de ingeniería destacadas
- **Cálculo server-side:** totales, modificadores, descuentos de cupones y correlativo de pedido (`orderNumber`) se calculan y asignan exclusivamente en el backend.
- **Persistencia dual (PostgreSQL / memoria):** si `DATABASE_URL` no está configurada o la conexión falla, el backend arranca con un store en memoria sembrado desde `backend/src/config/seedData.js`, la misma fuente que alimenta `prisma/seed.js`.
- **Aislamiento y arquitectura modular:** backend organizado por dominios (`modules/`) con pruebas automatizadas de aislamiento entre tenants, autenticación IAM, catálogo/storage, pedidos/SSE e integraciones de pago.
- **Proxy interno en Next.js:** `frontend-next/next.config.ts` proxya `/api/:path*` hacia `BACKEND_INTERNAL_URL`, simplificando el manejo de cookies `HttpOnly` entre frontend y API.
- **UI accesible y sin emojis:** iconografía consistente con SVG minimalistas (`lucide-react`) y badges tipográficos para estados y roles.

---

## Requisitos previos

- **Node.js** `>= 20.0.0` (frontend) / `>= 18.0.0` (backend)
- **npm**
- **PostgreSQL** (opcional para pruebas locales gracias al modo en memoria)

---

## Ejecución local

### 1. Backend

```bash
cd backend
npm install

# Opcional: configurar variables de entorno en backend/.env
# (DATABASE_URL, JWT_SECRET, MERCADOPAGO_ACCESS_TOKEN, etc.)

# Si utilizas PostgreSQL:
npm run prisma:generate
npm run prisma:migrate:deploy
npm run prisma:seed

# Iniciar en desarrollo
npm run dev
```

### 2. Frontend

En otra terminal:

```bash
cd frontend-next
npm install

# Opcional: configurar BACKEND_INTERNAL_URL en frontend-next/.env.local
# si el backend no corre en el puerto por defecto

npm run dev
```

---

## Scripts de calidad y pruebas

### Backend (`backend/`)
```bash
npm test                 # Ejecuta toda la suite de pruebas (isolation, auth, catalog, orders, SSE, payments)
npm run test:orders      # Pruebas del módulo de pedidos y streaming SSE
npm run test:auth        # Pruebas de seguridad IAM y autenticación
npm run test:isolation   # Pruebas de aislamiento multi-tenant
npm run typecheck        # Verificación de tipos TypeScript
npm run lint             # Análisis estático con ESLint
```

### Frontend (`frontend-next/`)
```bash
npm run build            # Build de producción Next.js
npm run typecheck        # Verificación de tipos TypeScript
npm run lint             # Análisis estático con ESLint
npm run format:check     # Verificación de formato con Prettier
```

---

## Despliegue

La plataforma está diseñada para desplegarse como instancia dedicada en:
- **Frontend:** Vercel (`frontend-next/`)
- **Backend:** Railway (`backend/`)
- **Base de datos y almacenamiento:** Supabase (PostgreSQL)

El detalle de aprovisionamiento y variables requeridas se encuentra en [`docs/INSTALACION_DEDICADA.md`](docs/INSTALACION_DEDICADA.md).

---

## Estado y licencia

Este repositorio se publica con fines de portafolio técnico y evaluación. **Todos los derechos reservados** — no se otorga licencia de uso, copia, modificación ni redistribución comercial sin autorización expresa del autor.

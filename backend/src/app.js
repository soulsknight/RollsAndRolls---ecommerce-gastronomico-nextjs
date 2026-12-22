const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const cookieParser = require('cookie-parser');
const { isAllowedFrontendOrigin } = require('./config/urlUtils');
const { isDedicated } = require('./config/deployment');
const { csrfProtection } = require('./middlewares/csrfProtection');
const { errorHandler } = require('./shared/errors/errorHandler');
const { resolveTenant } = require('./modules/tenants');

const { authRoutes, usersRoutes, platformRoutes, googleLoginCallback } = require('./modules/auth');
const { catalogRoutes } = require('./modules/catalog');
const { branchesRoutes } = require('./modules/branches');
const { ordersRoutes } = require('./modules/orders');
const { paymentsRoutes, publicPaymentWebhookRoutes } = require('./modules/payments');
const { supportRoutes } = require('./modules/support');
const { adminRoutes } = require('./modules/admin');

const app = express();
const isProd = process.env.NODE_ENV === 'production';

// Trust proxy necesario en Railway para cookies Secure + SameSite=None detrás de load balancer
app.set('trust proxy', 1);

// Seguridad HTTP con Helmet y política CSP estructurada (AUD-27)
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: [
          "'self'",
          'https://cdn.jsdelivr.net',
          'https://challenges.cloudflare.com',
          'https://maps.googleapis.com',
          'https://accounts.google.com',
          'https://sdk.mercadopago.com'
        ],
        styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
        fontSrc: ["'self'", 'data:', 'https://fonts.gstatic.com'],
        imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
        connectSrc: [
          "'self'",
          'https://routes.googleapis.com',
          'https://maps.googleapis.com',
          'https://places.googleapis.com',
          'https://nominatim.openstreetmap.org',
          'https://challenges.cloudflare.com',
          'https://api.mercadopago.com',
          'https://accounts.google.com'
        ],
        frameSrc: [
          "'self'",
          'https://challenges.cloudflare.com',
          'https://accounts.google.com',
          'https://www.mercadopago.cl',
          'https://www.mercadopago.com',
          'https://webpay3g.transbank.cl',
          'https://webpay3gint.transbank.cl'
        ],
        formAction: [
          "'self'",
          'https://webpay3g.transbank.cl',
          'https://webpay3gint.transbank.cl',
          'https://www.mercadopago.cl',
          'https://www.mercadopago.com'
        ],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: isProd ? [] : null
      }
    }
  })
);

// Configuración CORS estricta con soporte de Cookies HttpOnly (credentials: true)
app.use(
  cors({
    origin(origin, callback) {
      if (!origin || isAllowedFrontendOrigin(origin)) {
        return callback(null, true);
      }
      const corsErr = new Error(`Origen no permitido por CORS: ${origin}`);
      corsErr.status = 403;
      return callback(corsErr);
    },
    credentials: true,
    allowedHeaders: isProd
      ? ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Guest-Token']
      : ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Guest-Token', 'X-Tenant-Slug']
  })
);

app.use(
  express.json({
    limit: '5mb',
    verify(req, _res, buf) {
      if (String(req.originalUrl || req.url || '').startsWith('/api/payments/')) {
        req.rawBody = buf;
      }
    }
  })
);
app.use(express.urlencoded({ extended: true, limit: '5mb' }));
app.use(cookieParser());
app.use('/api', csrfProtection);

// Healthcheck
app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    service: 'Store API',
    timestamp: new Date().toISOString()
  });
});

// Rutas de plataforma MountainCorp, callback OAuth y webhooks dinámicos por :tenantId antes de resolveTenant
// M8.2: en modo dedicado no existe el backoffice de plataforma (se evalúa por petición).
app.use('/api/platform', (req, res, next) => {
  if (isDedicated()) {
    return res.status(404).json({ error: 'Endpoint no encontrado.' });
  }
  return next();
});
app.use('/api/platform', platformRoutes);
app.get('/api/auth/google/callback', googleLoginCallback);
app.use('/api/payments', publicPaymentWebhookRoutes);

// Resolución estricta de Tenant en servidor antes de cualquier módulo REST
app.use('/api', resolveTenant);

// Rutas REST modulares bajo /api/*
app.use('/api/auth', authRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/products', catalogRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/store', branchesRoutes);
app.use('/api/support', supportRoutes);
app.use('/api/admin', adminRoutes);

// Fallback 404 para endpoints REST bajo /api/* y rutas desconocidas
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint no encontrado.' });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Ruta no encontrada.' });
});

// Middleware global único de errores (AppError, ZodError, Prisma y fallos inesperados)
app.use(errorHandler);

module.exports = app;

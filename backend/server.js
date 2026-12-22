require('dotenv').config();
const os = require('os');
const app = require('./src/app');
const { connectDatabaseOrExit } = require('./src/config/db');
const { assertProductionSecrets } = require('./src/config/jwtSecret');
const { runStartupChecks } = require('./src/config/deployment');

// AUD-04: en producción se aborta si JWT_SECRET falta o es un placeholder.
assertProductionSecrets();

const PORT = process.env.PORT || 3000;

function getLocalLanIp() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name] || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return null;
}

async function startServer() {
  await connectDatabaseOrExit();
  console.log('[DB] Conectado exitosamente a PostgreSQL.');

  // M8.2: validación de modo de despliegue (DEPLOYMENT_MODE, DEFAULT_TENANT_SLUG, CORS, COOKIE_DOMAIN).
  const { basePrisma } = require('./src/config/db');
  const { errors, warnings } = await runStartupChecks(basePrisma);
  warnings.forEach((warning) => console.warn(`[CONFIG] ADVERTENCIA: ${warning}`));
  if (errors.length > 0) {
    errors.forEach((error) => console.error(`[CONFIG] ${error}`));
    console.error('[CONFIG] Configuración de despliegue inconsistente. Abortando arranque.');
    process.exit(1);
  }

  app.listen(PORT, '0.0.0.0', () => {
    const lanIp = getLocalLanIp();
    console.log('Servidor Backend corriendo en:');
    console.log(`   PC Local: http://localhost:${PORT}`);
    if (lanIp) {
      console.log(`   Red LAN:  http://${lanIp}:${PORT}`);
    }
  });
}

startServer();

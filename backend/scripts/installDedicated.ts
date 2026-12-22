export {};

/**
 * Comando `npm run install:dedicated` (M9). No interactivo: flags o variables PROVISION_*.
 * Encadena verificación de conexión, `prisma migrate deploy` y `provisionTenant()`.
 * La lógica vive en src/modules/tenants/installDedicated.cli.ts para poder testearla.
 */
require('dotenv').config();

const { runInstallDedicatedCli } =
  require('../src/modules/tenants/installDedicated.cli') as typeof import('../src/modules/tenants/installDedicated.cli');
const { basePrisma } = require('../src/config/db') as {
  basePrisma: import('@prisma/client').PrismaClient | null;
};

runInstallDedicatedCli(process.argv.slice(2), process.env)
  .then(async (code) => {
    await basePrisma?.$disconnect();
    process.exit(code);
  })
  .catch(async (err: unknown) => {
    console.error(`Error fatal: ${(err as Error).message}`);
    await basePrisma?.$disconnect();
    process.exit(2);
  });

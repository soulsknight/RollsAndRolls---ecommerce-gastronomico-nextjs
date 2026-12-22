/**
 * Comando `npm run provision:tenant` (M8.1). No interactivo: flags o variables PROVISION_*.
 * La lógica vive en src/modules/tenants/provisioning.cli.ts para poder testearla.
 */
require('dotenv').config();

const { runCli } =
  require('../src/modules/tenants/provisioning.cli') as typeof import('../src/modules/tenants/provisioning.cli');
const { basePrisma } = require('../src/config/db') as {
  basePrisma: import('@prisma/client').PrismaClient | null;
};

runCli(process.argv.slice(2), process.env)
  .then(async (code) => {
    await basePrisma?.$disconnect();
    process.exit(code);
  })
  .catch(async (err: unknown) => {
    console.error(`Error fatal: ${(err as Error).message}`);
    await basePrisma?.$disconnect();
    process.exit(2);
  });

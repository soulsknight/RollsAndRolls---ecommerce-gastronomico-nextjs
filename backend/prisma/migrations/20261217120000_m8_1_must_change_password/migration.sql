-- M8.1: contraseña temporal de aprovisionamiento. El DEFAULT false no afecta a usuarios existentes.
ALTER TABLE "User" ADD COLUMN "mustChangePassword" BOOLEAN NOT NULL DEFAULT false;

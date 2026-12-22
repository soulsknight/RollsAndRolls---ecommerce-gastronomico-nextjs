-- M5.1: el correlativo `orderNumber` es independiente por tenant y lo asigna la aplicacion
-- (allocateOrderNumber: advisory lock por tenant + MAX+1 dentro de la transaccion de creacion).
-- Se elimina el DEFAULT SERIAL global para que cualquier insercion que olvide el allocator falle
-- de forma explicita (NOT NULL) en vez de colisionar silenciosamente con @@unique([tenantId, orderNumber]).
ALTER TABLE "Order" ALTER COLUMN "orderNumber" DROP DEFAULT;
DROP SEQUENCE IF EXISTS "Order_orderNumber_seq";

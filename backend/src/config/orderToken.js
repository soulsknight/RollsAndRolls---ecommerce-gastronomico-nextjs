const crypto = require('crypto');
const { getJwtSecret } = require('./jwtSecret');

/**
 * Token determinista HMAC-SHA256 para pedidos de invitados.
 * Evita que conocer un UUID permita consultar o seguir pedidos ajenos (mitigación IDOR H-06).
 */
function computeGuestToken(orderId) {
  const secret = getJwtSecret();
  return crypto.createHmac('sha256', secret).update(String(orderId)).digest('hex');
}

module.exports = {
  computeGuestToken
};

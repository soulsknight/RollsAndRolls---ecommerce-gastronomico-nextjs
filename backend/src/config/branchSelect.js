// Proyección pública de sucursales (AUD-14): excluye credenciales privadas como mpAccessToken.
const PUBLIC_BRANCH_SELECT = {
  id: true,
  name: true,
  address: true,
  commune: true,
  phone: true,
  whatsapp: true,
  scheduleText: true,
  weeklyAvailability: true,
  mapsUrl: true,
  lat: true,
  lng: true,
  deliveryBaseFee: true,
  deliveryBaseRadiusKm: true,
  deliveryExtraPerKm: true,
  deliveryMaxRadiusKm: true,
  isOpen: true,
  createdAt: true
};

/**
 * Elimina credenciales sensibles (mpAccessToken) al serializar una sucursal.
 */
function sanitizeBranch(branch) {
  if (!branch || typeof branch !== 'object') return branch || null;
  const { mpAccessToken: _mpAccessToken, ...safeBranch } = branch;
  return safeBranch;
}

module.exports = {
  PUBLIC_BRANCH_SELECT,
  sanitizeBranch
};

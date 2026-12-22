const { OAuth2Client } = require('google-auth-library');

function getGoogleOAuthClient() {
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const backendUrl = (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
  const redirectUri = `${backendUrl}/api/auth/google/callback`;

  return new OAuth2Client(clientId, clientSecret, redirectUri);
}

function isGoogleOAuthConfigured() {
  const id = process.env.GOOGLE_CLIENT_ID || '';
  const secret = process.env.GOOGLE_CLIENT_SECRET || '';
  return Boolean(
    id &&
    secret &&
    !id.startsWith('tu_client_id') &&
    !secret.startsWith('tu_client_secret')
  );
}

module.exports = {
  getGoogleOAuthClient,
  isGoogleOAuthConfigured
};

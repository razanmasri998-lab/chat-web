// Reads settings from environment variables (.env values loaded by the host).
const config = {
  port: Number(process.env.PORT) || 4000,
  databaseUrl: process.env.DATABASE_URL,
  jwtSecret: process.env.JWT_SECRET,
  tokenTtlSeconds: 60 * 60 * 24 * 7, // login lasts 7 days
  cookieName: 'token',
  // Address of the web page allowed to open a WebSocket (the frontend dev server).
  clientOrigin: process.env.CLIENT_ORIGIN || 'http://localhost:5173',
  isProduction: process.env.NODE_ENV === 'production',
};

function assertConfig() {
  if (!config.databaseUrl) throw new Error('DATABASE_URL is not set');
  if (!config.jwtSecret || config.jwtSecret === 'change-me') {
    throw new Error('JWT_SECRET must be set to a long random value');
  }
}

module.exports = { config, assertConfig };

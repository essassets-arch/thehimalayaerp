const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

function parseDurationToSeconds(value?: string): number {
  if (!value) return 0;
  const trimmed = String(value).trim();
  if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
  const match = trimmed.match(/^(\d+)\s*([smhd])$/i);
  if (!match) return 0;
  const amount = parseInt(match[1], 10);
  const unit = match[2].toLowerCase();
  if (unit === 's') return amount;
  if (unit === 'm') return amount * 60;
  if (unit === 'h') return amount * 3600;
  if (unit === 'd') return amount * 86400;
  return 0;
}

/** Guarantee persistent login tokens last at least 30 days (prevents legacy 15m/1d/7d env overrides from auto-logging out users). */
function ensureMinimum30Days(raw?: string): string {
  const seconds = parseDurationToSeconds(raw);
  if (seconds >= THIRTY_DAYS_SECONDS && raw) {
    return raw.trim();
  }
  return '30d';
}

export default () => {
  const isProd = process.env.NODE_ENV === 'production';
  const defaultSecret = isProd ? undefined : 'secret';
  const accessSecret = process.env.JWT_ACCESS_SECRET || process.env.JWT_SECRET || defaultSecret;

  if (isProd && (!accessSecret || accessSecret.length < 32 || accessSecret === 'secret')) {
    throw new Error(
      'CRITICAL SECURITY CONFIGURATION ERROR: JWT_ACCESS_SECRET must be set to a cryptographically strong secret of at least 32 characters in production.',
    );
  }

  return {
    env: process.env.NODE_ENV || 'development',
    port: parseInt(process.env.PORT || '4000', 10),
    apiPrefix: process.env.API_PREFIX || 'api/v1',
    databaseUrl: process.env.DATABASE_URL,
    jwt: {
      accessSecret: accessSecret || 'himalaya_erp_jwt_secret_dev_minimum_length_32_chars',
      accessExpiresIn: ensureMinimum30Days(
        process.env.JWT_ACCESS_EXPIRES_IN || process.env.JWT_EXPIRES_IN,
      ),
      refreshSecret: process.env.JWT_REFRESH_SECRET || 'refresh-secret-dev-minimum-length-32-chars',
      refreshExpiresIn: ensureMinimum30Days(process.env.JWT_REFRESH_EXPIRES_IN),
    },
    frontendUrl: process.env.FRONTEND_URL,
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS || '12', 10),
  };
};

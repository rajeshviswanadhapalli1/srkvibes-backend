require('dotenv').config();

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing required environment variable: ${name}`);
  return value;
}

function normalizeOrigins(value) {
  return value
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
    .map((origin) => (origin.startsWith('http://') || origin.startsWith('https://') ? origin : `https://${origin}`))
    .join(',');
}

const env = {
  port: Number(process.env.PORT || 5001),
  mongoUri: required('MONGODB_URI'),
  corsOrigin: normalizeOrigins([
    process.env.CORS_ORIGIN || '',
    'http://localhost:3010',
    'http://127.0.0.1:3010',
    'https://srkvibes.vercel.app',
  ].filter(Boolean).join(',')),
  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    refreshSecret: required('JWT_REFRESH_SECRET'),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d',
  },
  cloudinary: {
    cloudName: process.env.CLOUDINARY_CLOUD_NAME || '',
    apiKey: process.env.CLOUDINARY_API_KEY || '',
    apiSecret: process.env.CLOUDINARY_API_SECRET || '',
  },
  admin: {
    email: (process.env.ADMIN_EMAIL || 'admin@srkvibes.com').toLowerCase(),
    password: process.env.ADMIN_PASSWORD || 'admin123',
    name: process.env.ADMIN_NAME || 'Admin',
  },
  appUrl: process.env.APP_URL || 'http://localhost:3010',
};

module.exports = env;

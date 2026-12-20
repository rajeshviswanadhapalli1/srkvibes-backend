const bcrypt = require('bcryptjs');
const ApiError = require('../utils/ApiError');
const { User, RefreshToken } = require('../models');
const { serializeUser } = require('../utils/serialize');
const {
  signAccessToken,
  signRefreshToken,
  hashToken,
  verifyRefresh,
  refreshExpiryDate,
} = require('../utils/tokens');

async function issueTokens(user) {
  const accessToken = signAccessToken(user);
  const refreshToken = signRefreshToken(user);
  await RefreshToken.create({
    user: user._id,
    tokenHash: hashToken(refreshToken),
    role: user.role,
    expiresAt: refreshExpiryDate(),
  });
  return {
    accessToken,
    refreshToken,
    user: serializeUser(user),
  };
}

async function register({ name, email, password, phone }) {
  if (!name || !email || !password) throw ApiError.badRequest('Name, email and password are required.');
  if (String(password).length < 6) throw ApiError.badRequest('Password must be at least 6 characters.');
  const exists = await User.findOne({ email: String(email).toLowerCase() });
  if (exists) throw ApiError.badRequest('An account with this email already exists.');
  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    phone: phone || '',
    passwordHash: await bcrypt.hash(password, 10),
    role: 'user',
  });
  return issueTokens(user);
}

async function login({ email, password, role }) {
  if (!email || !password) throw ApiError.badRequest('Email and password are required.');
  const user = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (!user) throw ApiError.unauthorized('Those details do not match.');
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw ApiError.unauthorized('Those details do not match.');
  const staff = user.role === 'admin' || user.role === 'superadmin' || user.role === 'assistant';
  if (role === 'admin' && !staff) throw ApiError.forbidden('This account cannot open the admin panel.');
  if (role === 'user' && user.role !== 'user') throw ApiError.forbidden('Use the admin login for this account.');
  return issueTokens(user);
}

async function refresh(refreshToken) {
  if (!refreshToken) throw ApiError.unauthorized('Refresh token is required.');
  let payload;
  try {
    payload = verifyRefresh(refreshToken);
  } catch {
    throw ApiError.unauthorized('Refresh token is invalid or expired.');
  }
  if (payload.type !== 'refresh') throw ApiError.unauthorized('Invalid refresh token.');
  const stored = await RefreshToken.findOne({ tokenHash: hashToken(refreshToken) });
  if (!stored || stored.revokedAt || stored.expiresAt < new Date()) {
    throw ApiError.unauthorized('Refresh token is invalid or expired.');
  }
  const user = await User.findById(payload.sub);
  if (!user || user.role !== payload.role) throw ApiError.unauthorized('Account not found.');
  stored.revokedAt = new Date();
  await stored.save();
  return issueTokens(user);
}

async function logout(refreshToken) {
  if (!refreshToken) return;
  await RefreshToken.updateOne(
    { tokenHash: hashToken(refreshToken), revokedAt: null },
    { revokedAt: new Date() }
  );
}

module.exports = { register, login, refresh, logout, issueTokens };

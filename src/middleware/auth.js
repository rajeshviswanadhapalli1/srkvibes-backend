const ApiError = require('../utils/ApiError');
const { verifyAccess } = require('../utils/tokens');
const { User } = require('../models');

async function authenticate(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    if (!token) throw ApiError.unauthorized();
    const payload = verifyAccess(token);
    if (payload.type !== 'access') throw ApiError.unauthorized('Invalid access token.');
    const user = await User.findById(payload.sub);
    if (!user) throw ApiError.unauthorized('Account not found.');
    if (user.role !== payload.role) throw ApiError.unauthorized('Token role mismatch.');
    req.user = user;
    next();
  } catch (error) {
    if (error instanceof ApiError) next(error);
    else next(ApiError.unauthorized('Session expired. Please sign in again.'));
  }
}

function authorize(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      next(ApiError.forbidden());
      return;
    }
    next();
  };
}

function requireMenu(menu) {
  return (req, res, next) => {
    if (req.user?.role !== 'assistant') {
      next();
      return;
    }
    if (menu === 'dashboard' || (req.user.menus || []).includes(menu)) {
      next();
      return;
    }
    next(ApiError.forbidden('This screen is not given to this assistant super admin.'));
  };
}

function requireStock(req, res, next) {
  if (req.user?.role === 'assistant' && !req.user.stockManage) {
    next(ApiError.forbidden('Stock manage is turned off for this assistant super admin.'));
    return;
  }
  next();
}

module.exports = { authenticate, authorize, requireMenu, requireStock };

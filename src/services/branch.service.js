const bcrypt = require('bcryptjs');
const ApiError = require('../utils/ApiError');
const { Branch, User, Product, Order, OfflineBill } = require('../models');
const { serializeBranch, serializeUser, slugify } = require('../utils/serialize');

const RESERVED = new Set([
  'products', 'cart', 'checkout', 'login', 'account', 'wishlist', 'about', 'contact',
  'faq', 'privacy', 'terms', 'admin', 'api', 'health',
]);

function isStaff(user) {
  return user?.role === 'admin' || user?.role === 'superadmin';
}

function isSuper(user) {
  return user?.role === 'superadmin';
}

function scopedBranch(user) {
  if (!user || isSuper(user)) return '';
  return user.branch || '';
}

function assertBranch(user, branch) {
  if (isSuper(user)) return;
  if (!user?.branch || user.branch !== branch) throw ApiError.forbidden('This belongs to another branch.');
}

async function listBranches() {
  const branches = await Branch.find().sort({ name: 1 });
  return branches.map(serializeBranch);
}

async function getBranch(slug) {
  const branch = await Branch.findOne({ slug });
  if (!branch) throw ApiError.notFound('This branch is not listed.');
  return serializeBranch(branch);
}

async function saveBranch(body, file, existingSlug) {
  const name = String(body.name || '').trim();
  if (!name) throw ApiError.badRequest('Branch name is required.');
  const slug = existingSlug || slugify(body.slug || body.id || name);
  if (!slug) throw ApiError.badRequest('Branch link is required.');
  if (RESERVED.has(slug)) throw ApiError.badRequest('That branch link is reserved.');
  if (!existingSlug) {
    const taken = await Branch.findOne({ slug });
    if (taken) throw ApiError.badRequest('A branch with this link already exists.');
  }
  const update = { slug, name };
  if (file?.path) {
    update.logo = file.path;
    update.logoPublicId = file.filename;
  } else if (!existingSlug && !body.keepLogo) {
    throw ApiError.badRequest('Upload a branch logo.');
  }
  const branch = existingSlug
    ? await Branch.findOneAndUpdate({ slug: existingSlug }, update, { new: true })
    : await Branch.create(update);
  if (!branch) throw ApiError.notFound('Branch not found.');
  return serializeBranch(branch);
}

async function listAdmins() {
  const admins = await User.find({ role: { $in: ['admin', 'superadmin'] } }).sort({ createdAt: -1 });
  return admins.map(serializeUser);
}

async function createAdmin({ name, email, password, branch }) {
  if (!name || !email || !password) throw ApiError.badRequest('Name, email and password are required.');
  if (String(password).length < 6) throw ApiError.badRequest('Password must be at least 6 characters.');
  const slug = String(branch || '').trim();
  const found = await Branch.findOne({ slug });
  if (!found) throw ApiError.badRequest('Choose a branch for this admin.');
  const exists = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (exists) throw ApiError.badRequest('An account with this email already exists.');
  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    passwordHash: await bcrypt.hash(password, 10),
    role: 'admin',
    branch: slug,
  });
  return serializeUser(user);
}

async function ensureBranches() {
  let main = await Branch.findOne({ slug: 'srkvibes' });
  if (!main) {
    main = await Branch.create({ slug: 'srkvibes', name: 'SRK Vibes' });
  }
  await Product.updateMany(
    { $or: [{ branch: { $exists: false } }, { branch: '' }, { branch: null }] },
    { $set: { branch: 'srkvibes' } }
  );
  await Order.updateMany(
    { $or: [{ branch: { $exists: false } }, { branch: '' }, { branch: null }] },
    { $set: { branch: 'srkvibes' } }
  );
  await OfflineBill.updateMany(
    { $or: [{ branch: { $exists: false } }, { branch: '' }, { branch: null }] },
    { $set: { branch: 'srkvibes' } }
  );
  await User.updateMany(
    { role: 'admin', $or: [{ branch: { $exists: false } }, { branch: '' }, { branch: null }] },
    { $set: { role: 'superadmin' } }
  );
}

module.exports = {
  isStaff,
  isSuper,
  scopedBranch,
  assertBranch,
  listBranches,
  getBranch,
  saveBranch,
  listAdmins,
  createAdmin,
  ensureBranches,
};

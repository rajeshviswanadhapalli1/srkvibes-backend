const bcrypt = require('bcryptjs');
const ApiError = require('../utils/ApiError');
const { Branch, User, Product, Order, OfflineBill, Setting } = require('../models');
const { serializeBranch, serializeUser, slugify } = require('../utils/serialize');

const RESERVED = new Set([
  'products', 'cart', 'checkout', 'login', 'account', 'wishlist', 'about', 'contact',
  'faq', 'privacy', 'terms', 'admin', 'api', 'health', 'portfolio',
]);

function isStaff(user) {
  return user?.role === 'admin' || user?.role === 'superadmin' || user?.role === 'assistant';
}

function isSuper(user) {
  return user?.role === 'superadmin';
}

function seesAllBranches(user) {
  return user?.role === 'superadmin' || user?.role === 'assistant';
}

function canManageStock(user) {
  if (!user) return false;
  if (user.role === 'assistant') return Boolean(user.stockManage);
  return user.role === 'admin' || user.role === 'superadmin';
}

function scopedBranch(user) {
  if (!user || seesAllBranches(user)) return '';
  return user.branch || '__none__';
}

function assertBranch(user, branch) {
  if (seesAllBranches(user)) return;
  if (!user?.branch || user.branch !== branch) throw ApiError.forbidden('This belongs to another branch.');
}

async function listBranches(options) {
  const branches = await Branch.find().sort({ name: 1 });
  return branches.map((branch) => serializeBranch(branch, options));
}

async function getBranch(slug, options) {
  const branch = await Branch.findOne({ slug });
  if (!branch) throw ApiError.notFound('This branch is not listed.');
  return serializeBranch(branch, options);
}

function paymentTarget(admin, requested) {
  if (seesAllBranches(admin)) return String(requested || 'srkvibes').trim() || 'srkvibes';
  if (!admin?.branch) throw ApiError.forbidden('This admin is not attached to a branch.');
  if (requested && requested !== admin.branch) throw ApiError.forbidden('This belongs to another branch.');
  return admin.branch;
}

async function saveBranchPayment(admin, body, file) {
  const slug = paymentTarget(admin, body.branch);
  const branch = await Branch.findOne({ slug });
  if (!branch) throw ApiError.notFound('Branch not found.');
  if (body.upiId != null) {
    const upiId = String(body.upiId || '').trim();
    if (upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(upiId)) throw ApiError.badRequest('The UPI ID should look like name@bank.');
    branch.upiId = upiId;
  }
  if (body.upiName != null) branch.upiName = String(body.upiName || '').trim();
  if (file?.path) {
    branch.paymentQrUrl = file.path;
    branch.paymentQrPublicId = file.filename;
  }
  await branch.save();
  if (slug === 'srkvibes') {
    const setting = await Setting.findOne({ key: 'store' });
    if (setting) {
      setting.upiId = branch.upiId;
      setting.upiName = branch.upiName;
      if (branch.paymentQrUrl) {
        setting.paymentQrUrl = branch.paymentQrUrl;
        setting.paymentQrPublicId = branch.paymentQrPublicId;
      }
      await setting.save();
    }
  }
  return serializeBranch(branch, { payment: true });
}

async function paymentForBranch(slug) {
  const branch = await Branch.findOne({ slug: slug || 'srkvibes' });
  const setting = await Setting.findOne({ key: 'store' });
  const main = !slug || slug === 'srkvibes';
  return {
    name: branch?.name || setting?.websiteName || 'SRK Vibes',
    upiId: String(branch?.upiId || (main ? setting?.upiId : '') || '').trim(),
    upiName: String(branch?.upiName || (main ? setting?.upiName : '') || branch?.name || setting?.websiteName || 'SRK Vibes').trim(),
    paymentQrUrl: branch?.paymentQrUrl || (main ? setting?.paymentQrUrl : '') || '',
  };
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

const ASSISTANT_MENUS = [
  'dashboard', 'products', 'portfolio', 'categories', 'orders', 'customers', 'payments',
  'barcodes', 'offline-bill', 'offline-bills', 'sales-bills', 'expenses', 'custom-products',
];

function cleanMenus(menus) {
  const list = Array.isArray(menus) ? menus : [];
  return [...new Set(list.map((item) => String(item)).filter((item) => ASSISTANT_MENUS.includes(item)))];
}

async function listAdmins() {
  const admins = await User.find({ role: { $in: ['admin', 'superadmin', 'assistant'] } }).sort({ createdAt: -1 });
  return admins.map(serializeUser);
}

async function listAssistants() {
  const assistants = await User.find({ role: 'assistant' }).sort({ createdAt: -1 });
  return assistants.map(serializeUser);
}

async function createAssistant({ name, email, password, menus, stockManage }) {
  if (!name || !email || !password) throw ApiError.badRequest('Name, email and password are required.');
  if (String(password).length < 6) throw ApiError.badRequest('Password must be at least 6 characters.');
  const chosen = cleanMenus(menus);
  if (!chosen.length) throw ApiError.badRequest('Choose at least one menu for this assistant.');
  const exists = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (exists) throw ApiError.badRequest('An account with this email already exists.');
  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    passwordHash: await bcrypt.hash(password, 10),
    role: 'assistant',
    menus: chosen.includes('dashboard') ? chosen : ['dashboard', ...chosen],
    stockManage: stockManage === true || stockManage === 'true',
  });
  return serializeUser(user);
}

async function updateAssistant(id, { name, password, menus, stockManage }) {
  const user = await User.findById(id);
  if (!user || user.role !== 'assistant') throw ApiError.notFound('Assistant super admin not found.');
  if (name != null) user.name = String(name).trim() || user.name;
  if (password) {
    if (String(password).length < 6) throw ApiError.badRequest('Password must be at least 6 characters.');
    user.passwordHash = await bcrypt.hash(password, 10);
  }
  if (menus != null) {
    const chosen = cleanMenus(menus);
    if (!chosen.length) throw ApiError.badRequest('Choose at least one menu for this assistant.');
    user.menus = chosen.includes('dashboard') ? chosen : ['dashboard', ...chosen];
  }
  if (stockManage != null) user.stockManage = stockManage === true || stockManage === 'true';
  await user.save();
  return serializeUser(user);
}

async function deleteAssistant(id) {
  const user = await User.findById(id);
  if (!user || user.role !== 'assistant') throw ApiError.notFound('Assistant super admin not found.');
  await user.deleteOne();
}

async function createAdmin({ name, email, password, branch, branchName, slug: branchSlug }, file) {
  if (!name || !email || !password) throw ApiError.badRequest('Name, email and password are required.');
  if (String(password).length < 6) throw ApiError.badRequest('Password must be at least 6 characters.');
  const label = String(branchName || branch || '').trim();
  const slug = slugify(branchSlug || branch || label);
  if (!label || !slug) throw ApiError.badRequest('Branch name is required.');
  if (RESERVED.has(slug)) throw ApiError.badRequest('That branch link is reserved.');
  if (!file?.path) throw ApiError.badRequest('Upload the branch logo.');
  const exists = await User.findOne({ email: String(email).toLowerCase().trim() });
  if (exists) throw ApiError.badRequest('An account with this email already exists.');

  let found = await Branch.findOne({ slug });
  if (!found) {
    found = await Branch.create({
      slug,
      name: label,
      logo: file.path,
      logoPublicId: file.filename,
    });
  } else {
    found.name = label;
    found.logo = file.path;
    found.logoPublicId = file.filename;
    await found.save();
  }

  const user = await User.create({
    name: String(name).trim(),
    email: String(email).toLowerCase().trim(),
    passwordHash: await bcrypt.hash(password, 10),
    role: 'admin',
    branch: found.slug,
  });
  return { admin: serializeUser(user), branch: serializeBranch(found) };
}

async function ensureBranches() {
  let main = await Branch.findOne({ slug: 'srkvibes' });
  if (!main) {
    main = await Branch.create({ slug: 'srkvibes', name: 'SRK Vibes' });
  }
  const setting = await Setting.findOne({ key: 'store' });
  if (setting && !main.upiId && setting.upiId) {
    main.upiId = setting.upiId;
    main.upiName = setting.upiName || main.name;
    main.paymentQrUrl = setting.paymentQrUrl || '';
    main.paymentQrPublicId = setting.paymentQrPublicId || '';
    await main.save();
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
  seesAllBranches,
  canManageStock,
  scopedBranch,
  assertBranch,
  listBranches,
  getBranch,
  saveBranch,
  saveBranchPayment,
  paymentForBranch,
  listAdmins,
  createAdmin,
  listAssistants,
  createAssistant,
  updateAssistant,
  deleteAssistant,
  ASSISTANT_MENUS,
  ensureBranches,
};

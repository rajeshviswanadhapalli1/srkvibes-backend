const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const authService = require('../services/auth.service');
const catalog = require('../services/catalog.service');
const commerce = require('../services/commerce.service');
const branches = require('../services/branch.service');
const { serializeUser } = require('../utils/serialize');

const staff = authorize('admin', 'superadmin');
const superOnly = authorize('superadmin');

const router = express.Router();

router.get('/health', (req, res) => {
  res.json({ ok: true, message: 'SRK Vibes API is running' });
});

router.post('/auth/register', asyncHandler(async (req, res) => {
  res.status(201).json(await authService.register(req.body || {}));
}));

router.post('/auth/login', asyncHandler(async (req, res) => {
  res.json(await authService.login({ ...(req.body || {}), role: 'user' }));
}));

router.post('/auth/admin/login', asyncHandler(async (req, res) => {
  res.json(await authService.login({ ...(req.body || {}), role: 'admin' }));
}));

router.post('/auth/refresh', asyncHandler(async (req, res) => {
  res.json(await authService.refresh(req.body?.refreshToken));
}));

router.post('/auth/logout', asyncHandler(async (req, res) => {
  await authService.logout(req.body?.refreshToken);
  res.json({ ok: true });
}));

router.get('/auth/me', authenticate, asyncHandler(async (req, res) => {
  res.json({ user: serializeUser(req.user) });
}));

router.get('/store', asyncHandler(async (req, res) => {
  res.json(await commerce.getPublicStore());
}));

router.get('/categories', asyncHandler(async (req, res) => {
  res.json({ categories: await catalog.listCategories() });
}));

router.get('/branches', asyncHandler(async (req, res) => {
  res.json({ branches: await branches.listBranches() });
}));

router.get('/branches/:slug', asyncHandler(async (req, res) => {
  res.json({ branch: await branches.getBranch(req.params.slug) });
}));

router.get('/portfolios', asyncHandler(async (req, res) => {
  res.json({ portfolios: await commerce.listPortfolios(req.query.branch) });
}));

router.get('/products', asyncHandler(async (req, res) => {
  res.json({ products: await catalog.listProducts(req.query.branch) });
}));

router.get('/products/:id', asyncHandler(async (req, res) => {
  res.json({ product: await catalog.getProduct(req.params.id) });
}));

router.get('/cart', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ cart: await commerce.getCart(req.user._id) });
}));

router.post('/cart', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ cart: await commerce.addToCart(req.user._id, req.body || {}) });
}));

router.patch('/cart/:variantId', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ cart: await commerce.setCartQty(req.user._id, req.params.variantId, req.body?.qty) });
}));

router.delete('/cart', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ cart: await commerce.clearCart(req.user._id) });
}));

router.get('/wishlist', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ wishlist: await commerce.getWishlist(req.user._id) });
}));

router.post('/wishlist/:productId', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ wishlist: await commerce.toggleWishlist(req.user._id, req.params.productId) });
}));

router.post('/orders/checkout', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.status(201).json(await commerce.createCheckout(req.user, req.body || {}));
}));

router.get('/orders/:id/status', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json(await commerce.paymentStatus(req.user, req.params.id));
}));

router.post('/orders/:id/utr', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json(await commerce.submitUtr(req.user, req.params.id, req.body?.utr));
}));

router.get('/orders/mine', authenticate, authorize('user'), asyncHandler(async (req, res) => {
  res.json({ orders: await commerce.myOrders(req.user._id) });
}));

router.get('/admin/portfolios', authenticate, staff, asyncHandler(async (req, res) => {
  const branch = req.user.role === 'superadmin' ? req.query.branch : req.user.branch;
  res.json({ portfolios: await commerce.listPortfolios(branch) });
}));

router.post('/admin/portfolios', authenticate, staff, upload.portfolioImage, asyncHandler(async (req, res) => {
  res.status(201).json({ portfolio: await commerce.savePortfolio(req.body || {}, req.file, req.user) });
}));

router.delete('/admin/portfolios/:id', authenticate, staff, asyncHandler(async (req, res) => {
  await commerce.deletePortfolio(req.params.id, req.user);
  res.json({ ok: true });
}));

router.get('/admin/products', authenticate, staff, asyncHandler(async (req, res) => {
  const branch = req.user.role === 'superadmin' ? req.query.branch : (req.user.branch || '__none__');
  res.json({ products: await catalog.listProducts(branch) });
}));

router.get('/admin/orders', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ orders: await commerce.adminOrders(req.user) });
}));

router.patch('/admin/orders/:id', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ order: await commerce.updateOrderStatus(req.params.id, req.body?.status, req.user) });
}));

router.get('/admin/payments', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ payments: await commerce.adminPayments(req.user) });
}));

router.post('/admin/payments/:order/confirm', authenticate, staff, asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, true, req.body?.utr, req.body?.amount, req.user));
}));

router.post('/admin/payments/:order/fail', authenticate, staff, asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, false, undefined, undefined, req.user));
}));

router.get('/admin/customers', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ customers: await commerce.adminCustomers(req.user) });
}));

router.get('/admin/bills', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ bills: await commerce.listBills(req.user) });
}));

router.post('/admin/bills', authenticate, staff, asyncHandler(async (req, res) => {
  res.status(201).json({ bill: await commerce.createOfflineBill(req.body || {}, req.user) });
}));

router.get('/admin/barcode/:code', authenticate, staff, asyncHandler(async (req, res) => {
  const match = await catalog.findByBarcode(req.params.code, req.user);
  res.json({ match });
}));

router.post('/admin/categories', authenticate, superOnly, upload.categoryImage, asyncHandler(async (req, res) => {
  res.status(201).json({ category: await catalog.saveCategory(req.body || {}, req.file) });
}));

router.put('/admin/categories/:id', authenticate, superOnly, upload.categoryImage, asyncHandler(async (req, res) => {
  res.json({ category: await catalog.saveCategory(req.body || {}, req.file, req.params.id) });
}));

router.post('/admin/products', authenticate, staff, upload.productImage, asyncHandler(async (req, res) => {
  res.status(201).json({ product: await catalog.saveProduct(req.body || {}, req.file, undefined, req.user) });
}));

router.put('/admin/products/:id', authenticate, staff, upload.productImage, asyncHandler(async (req, res) => {
  res.json({ product: await catalog.saveProduct(req.body || {}, req.file, req.params.id, req.user) });
}));

router.delete('/admin/products/:id', authenticate, staff, asyncHandler(async (req, res) => {
  await catalog.deleteProduct(req.params.id, req.user);
  res.json({ ok: true });
}));

router.patch('/admin/products/:id/variants/:variantId/stock', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ product: await catalog.updateVariantStock(req.params.id, req.params.variantId, req.body?.stock, req.user) });
}));

router.put('/admin/settings', authenticate, superOnly, asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.updateSettings(req.body || {}) });
}));

router.put('/admin/payment-qr', authenticate, superOnly, upload.paymentQr, asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.savePaymentQr(req.file) });
}));

router.put('/admin/settings/hero', authenticate, superOnly, upload.settingsImage, asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.saveStoreImage('heroImage', req.file) });
}));

router.get('/admin/branches', authenticate, staff, asyncHandler(async (req, res) => {
  const all = await branches.listBranches({ payment: true });
  res.json({ branches: req.user.role === 'superadmin' ? all : all.filter((item) => item.id === req.user.branch) });
}));

router.put('/admin/branch-payment', authenticate, staff, asyncHandler(async (req, res) => {
  res.json({ branch: await branches.saveBranchPayment(req.user, req.body || {}) });
}));

router.put('/admin/branch-payment-qr', authenticate, staff, upload.paymentQr, asyncHandler(async (req, res) => {
  res.json({ branch: await branches.saveBranchPayment(req.user, req.body || {}, req.file) });
}));

router.post('/admin/branches', authenticate, superOnly, upload.branchLogo, asyncHandler(async (req, res) => {
  res.status(201).json({ branch: await branches.saveBranch(req.body || {}, req.file) });
}));

router.put('/admin/branches/:id', authenticate, staff, upload.branchLogo, asyncHandler(async (req, res) => {
  if (req.user.role !== 'superadmin' && req.user.branch !== req.params.id) {
    res.status(403).json({ message: 'This belongs to another branch.' });
    return;
  }
  res.json({ branch: await branches.saveBranch(req.body || {}, req.file, req.params.id) });
}));

router.get('/admin/admins', authenticate, superOnly, asyncHandler(async (req, res) => {
  res.json({ admins: await branches.listAdmins() });
}));

router.post('/admin/admins', authenticate, superOnly, upload.branchLogo, asyncHandler(async (req, res) => {
  res.status(201).json(await branches.createAdmin(req.body || {}, req.file));
}));

module.exports = router;

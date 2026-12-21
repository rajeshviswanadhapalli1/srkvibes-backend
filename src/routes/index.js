const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize, requireMenu, requireStock } = require('../middleware/auth');
const upload = require('../middleware/upload');
const authService = require('../services/auth.service');
const catalog = require('../services/catalog.service');
const commerce = require('../services/commerce.service');
const money = require('../services/money.service');
const custom = require('../services/custom.service');
const branches = require('../services/branch.service');
const { serializeUser } = require('../utils/serialize');

const staff = authorize('admin', 'superadmin', 'assistant');
const superOnly = authorize('superadmin');
const wide = (user) => user.role === 'superadmin' || user.role === 'assistant';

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
  const page = await commerce.listPortfolios(req.query.branch, req.query);
  res.json({ portfolios: page.items, ...page });
}));

router.get('/products', asyncHandler(async (req, res) => {
  const page = await catalog.listProducts(req.query.branch, { query: req.query });
  res.json({ products: page.items, ...page });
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
  const page = await commerce.wishlistProducts(req.user._id, req.query);
  res.json({ wishlist: page.wishlist, products: page.items, ...page });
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
  const page = await commerce.myOrders(req.user._id, req.query);
  res.json({ orders: page.items, ...page });
}));

router.get('/admin/portfolios', authenticate, staff, asyncHandler(async (req, res) => {
  const branch = wide(req.user) ? req.query.branch : req.user.branch;
  const page = await commerce.listPortfolios(branch, req.query);
  res.json({ portfolios: page.items, ...page });
}));

router.get('/admin/summary', authenticate, staff, asyncHandler(async (req, res) => {
  res.json(await commerce.adminSummary(req.user));
}));

router.post('/admin/portfolios', authenticate, staff, requireMenu('portfolio'), upload.portfolioImage, asyncHandler(async (req, res) => {
  res.status(201).json({ portfolio: await commerce.savePortfolio(req.body || {}, req.file, req.user) });
}));

router.delete('/admin/portfolios/:id', authenticate, staff, requireMenu('portfolio'), asyncHandler(async (req, res) => {
  await commerce.deletePortfolio(req.params.id, req.user);
  res.json({ ok: true });
}));

router.get('/admin/products', authenticate, staff, asyncHandler(async (req, res) => {
  const branch = wide(req.user) ? req.query.branch : (req.user.branch || '__none__');
  const page = await catalog.listProducts(branch, { staff: true, query: req.query });
  res.json({ products: page.items, ...page });
}));

router.get('/admin/barcodes', authenticate, staff, asyncHandler(async (req, res) => {
  const branch = wide(req.user) ? req.query.branch : (req.user.branch || '__none__');
  const page = await catalog.listBarcodes(branch, req.query);
  res.json({ barcodes: page.items, products: page.products, ...page });
}));

router.get('/admin/products/:id', authenticate, staff, asyncHandler(async (req, res) => {
  const product = await catalog.getProduct(req.params.id, { staff: true });
  if (!wide(req.user) && product.branch !== req.user.branch) {
    res.status(403).json({ message: 'This belongs to another branch.' });
    return;
  }
  res.json({ product });
}));

router.get('/admin/orders', authenticate, staff, asyncHandler(async (req, res) => {
  const page = await commerce.adminOrders(req.user, req.query);
  res.json({ orders: page.items, ...page });
}));

router.patch('/admin/orders/:id', authenticate, staff, requireMenu('orders'), asyncHandler(async (req, res) => {
  res.json({ order: await commerce.updateOrderStatus(req.params.id, req.body?.status, req.user) });
}));

router.get('/admin/payments', authenticate, staff, asyncHandler(async (req, res) => {
  const page = await commerce.adminPayments(req.user, req.query);
  res.json({ payments: page.items, ...page });
}));

router.post('/admin/payments/:order/confirm', authenticate, staff, requireMenu('payments'), asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, true, req.body?.utr, req.body?.amount, req.user));
}));

router.post('/admin/payments/:order/fail', authenticate, staff, requireMenu('payments'), asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, false, undefined, undefined, req.user));
}));

router.get('/admin/customers', authenticate, staff, asyncHandler(async (req, res) => {
  const page = await commerce.adminCustomers(req.user, req.query);
  res.json({ customers: page.items, ...page });
}));

router.get('/admin/bills', authenticate, staff, asyncHandler(async (req, res) => {
  const page = await commerce.listBills(req.user, req.query);
  res.json({ bills: page.items, ...page });
}));

router.post('/admin/bills', authenticate, staff, requireMenu('offline-bill'), asyncHandler(async (req, res) => {
  res.status(201).json({ bill: await commerce.createOfflineBill(req.body || {}, req.user) });
}));

router.get('/admin/sales-bills', authenticate, staff, requireMenu('sales-bills'), asyncHandler(async (req, res) => {
  res.json(await money.billsReport(req.user, req.query));
}));

router.get('/admin/sales-bills/export', authenticate, staff, requireMenu('sales-bills'), asyncHandler(async (req, res) => {
  const file = await money.billsWorkbook(req.user, req.query);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(Buffer.from(file.buffer));
}));

router.get('/admin/expenses', authenticate, staff, requireMenu('expenses'), asyncHandler(async (req, res) => {
  res.json(await money.listExpenses(req.user, req.query));
}));

router.post('/admin/expenses', authenticate, staff, requireMenu('expenses'), asyncHandler(async (req, res) => {
  res.status(201).json({ expense: await money.createExpense(req.user, req.body || {}) });
}));

router.delete('/admin/expenses/:id', authenticate, staff, requireMenu('expenses'), asyncHandler(async (req, res) => {
  await money.deleteExpense(req.user, req.params.id);
  res.json({ ok: true });
}));

router.get('/admin/expenses/export', authenticate, staff, requireMenu('expenses'), asyncHandler(async (req, res) => {
  const file = await money.expensesWorkbook(req.user, req.query);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
  res.send(Buffer.from(file.buffer));
}));

router.get('/admin/barcode/:code', authenticate, staff, asyncHandler(async (req, res) => {
  const match = await catalog.findByBarcode(req.params.code, req.user);
  res.json({ match });
}));

router.get('/admin/custom-orders', authenticate, staff, asyncHandler(async (req, res) => {
  const page = await custom.listCustomOrders(req.user, req.query.date, req.query);
  res.json({
    orders: page.items,
    dates: await custom.customDates(req.user),
    ...page,
  });
}));

router.post('/admin/custom-orders', authenticate, staff, requireMenu('custom-products'), upload.customSample, asyncHandler(async (req, res) => {
  res.status(201).json({ order: await custom.createCustomOrder(req.body || {}, req.file, req.user) });
}));

router.patch('/admin/custom-orders/:id', authenticate, staff, requireMenu('custom-products'), asyncHandler(async (req, res) => {
  res.json({ order: await custom.updateCustomOrder(req.params.id, req.body || {}, req.user) });
}));

router.post('/admin/categories', authenticate, superOnly, upload.categoryImage, asyncHandler(async (req, res) => {
  res.status(201).json({ category: await catalog.saveCategory(req.body || {}, req.file) });
}));

router.put('/admin/categories/:id', authenticate, superOnly, upload.categoryImage, asyncHandler(async (req, res) => {
  res.json({ category: await catalog.saveCategory(req.body || {}, req.file, req.params.id) });
}));

router.post('/admin/products', authenticate, staff, requireMenu('products'), upload.productImage, asyncHandler(async (req, res) => {
  res.status(201).json({ product: await catalog.saveProduct(req.body || {}, req.file, undefined, req.user) });
}));

router.put('/admin/products/:id', authenticate, staff, requireMenu('products'), upload.productImage, asyncHandler(async (req, res) => {
  res.json({ product: await catalog.saveProduct(req.body || {}, req.file, req.params.id, req.user) });
}));

router.delete('/admin/products/:id', authenticate, staff, requireMenu('products'), asyncHandler(async (req, res) => {
  await catalog.deleteProduct(req.params.id, req.user);
  res.json({ ok: true });
}));

router.patch('/admin/products/:id/variants/:variantId/stock', authenticate, staff, requireStock, asyncHandler(async (req, res) => {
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
  res.json({ branches: wide(req.user) ? all : all.filter((item) => item.id === req.user.branch) });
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

router.get('/admin/assistants', authenticate, superOnly, asyncHandler(async (req, res) => {
  res.json({ assistants: await branches.listAssistants(), menus: branches.ASSISTANT_MENUS });
}));

router.post('/admin/assistants', authenticate, superOnly, asyncHandler(async (req, res) => {
  res.status(201).json({ assistant: await branches.createAssistant(req.body || {}) });
}));

router.patch('/admin/assistants/:id', authenticate, superOnly, asyncHandler(async (req, res) => {
  res.json({ assistant: await branches.updateAssistant(req.params.id, req.body || {}) });
}));

router.delete('/admin/assistants/:id', authenticate, superOnly, asyncHandler(async (req, res) => {
  await branches.deleteAssistant(req.params.id);
  res.json({ ok: true });
}));

module.exports = router;

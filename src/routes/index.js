const express = require('express');
const asyncHandler = require('../utils/asyncHandler');
const { authenticate, authorize } = require('../middleware/auth');
const upload = require('../middleware/upload');
const authService = require('../services/auth.service');
const catalog = require('../services/catalog.service');
const commerce = require('../services/commerce.service');
const { serializeUser } = require('../utils/serialize');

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

router.get('/products', asyncHandler(async (req, res) => {
  res.json({ products: await catalog.listProducts() });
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

router.get('/admin/orders', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ orders: await commerce.adminOrders() });
}));

router.patch('/admin/orders/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ order: await commerce.updateOrderStatus(req.params.id, req.body?.status) });
}));

router.get('/admin/payments', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ payments: await commerce.adminPayments() });
}));

router.post('/admin/payments/:order/confirm', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, true, req.body?.utr, req.body?.amount));
}));

router.post('/admin/payments/:order/fail', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json(await commerce.confirmQrPayment(req.params.order, false));
}));

router.get('/admin/customers', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ customers: await commerce.adminCustomers() });
}));

router.get('/admin/bills', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ bills: await commerce.listBills() });
}));

router.post('/admin/bills', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.status(201).json({ bill: await commerce.createOfflineBill(req.body || {}) });
}));

router.get('/admin/barcode/:code', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const match = await catalog.findByBarcode(req.params.code);
  res.json({ match });
}));

router.post('/admin/categories', authenticate, authorize('admin'), upload.categoryImage, asyncHandler(async (req, res) => {
  res.status(201).json({ category: await catalog.saveCategory(req.body || {}, req.file) });
}));

router.put('/admin/categories/:id', authenticate, authorize('admin'), upload.categoryImage, asyncHandler(async (req, res) => {
  res.json({ category: await catalog.saveCategory(req.body || {}, req.file, req.params.id) });
}));

router.post('/admin/products', authenticate, authorize('admin'), upload.productImage, asyncHandler(async (req, res) => {
  res.status(201).json({ product: await catalog.saveProduct(req.body || {}, req.file) });
}));

router.put('/admin/products/:id', authenticate, authorize('admin'), upload.productImage, asyncHandler(async (req, res) => {
  res.json({ product: await catalog.saveProduct(req.body || {}, req.file, req.params.id) });
}));

router.delete('/admin/products/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  await catalog.deleteProduct(req.params.id);
  res.json({ ok: true });
}));

router.patch('/admin/products/:id/variants/:variantId/stock', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ product: await catalog.updateVariantStock(req.params.id, req.params.variantId, req.body?.stock) });
}));

router.put('/admin/settings', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.updateSettings(req.body || {}) });
}));

router.put('/admin/payment-qr', authenticate, authorize('admin'), upload.paymentQr, asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.savePaymentQr(req.file) });
}));

router.put('/admin/settings/hero', authenticate, authorize('admin'), upload.settingsImage, asyncHandler(async (req, res) => {
  res.json({ settings: await commerce.saveStoreImage('heroImage', req.file) });
}));

module.exports = router;

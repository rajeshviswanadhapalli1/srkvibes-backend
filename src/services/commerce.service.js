const QRCode = require('qrcode');
const ApiError = require('../utils/ApiError');
const {
  Product, CartItem, Wishlist, Order, Payment, OfflineBill, Setting, User, Counter, Faq, Collection, Portfolio,
} = require('../models');
const { listBranches, scopedBranch, assertBranch, isSuper, paymentForBranch } = require('./branch.service');
const {
  serializeOrder, serializePayment, serializeBill, serializeSettings, serializePortfolio, today, nowStamp,
} = require('../utils/serialize');

async function nextNumber(key, prefix, width) {
  const counter = await Counter.findOneAndUpdate(
    { key },
    { $inc: { value: 1 } },
    { new: true, upsert: true }
  );
  return `${prefix}${String(counter.value).padStart(width, '0')}`;
}

async function getSettingsDoc() {
  let setting = await Setting.findOne({ key: 'store' });
  if (!setting) setting = await Setting.create({ key: 'store' });
  return setting;
}

async function getPublicStore() {
  const setting = await getSettingsDoc();
  const faqs = await Faq.find().sort({ order: 1 });
  const collections = await Collection.find().sort({ title: 1 });
  return {
    settings: serializeSettings(setting),
    showPrices: setting.showPrices,
    faqs: faqs.map((item) => ({ q: item.q, a: item.a })),
    collections: collections.map((item) => ({ id: item.slug, title: item.title, image: item.image, query: item.query })),
    branches: await listBranches(),
    portfolios: (await Portfolio.find().sort({ createdAt: -1 })).map(serializePortfolio),
  };
}

async function listPortfolios(branch) {
  const filter = branch ? { branch } : {};
  const items = await Portfolio.find(filter).sort({ createdAt: -1 });
  return items.map(serializePortfolio);
}

async function savePortfolio(body, file, admin) {
  const title = String(body.title || '').trim();
  if (!title) throw ApiError.badRequest('Portfolio title is required.');
  if (!file?.path) throw ApiError.badRequest('Upload a portfolio photo.');
  const branch = isSuper(admin) ? String(body.branch || '').trim() : admin.branch;
  if (!branch) throw ApiError.badRequest('Choose a branch for this portfolio.');
  if (!isSuper(admin)) assertBranch(admin, branch);
  const item = await Portfolio.create({
    title,
    caption: String(body.caption || '').trim(),
    image: file.path,
    imagePublicId: file.filename,
    branch,
  });
  return serializePortfolio(item);
}

async function deletePortfolio(id, admin) {
  const item = await Portfolio.findById(id);
  if (!item) throw ApiError.notFound('Portfolio photo not found.');
  assertBranch(admin, item.branch);
  await item.deleteOne();
}

async function getCart(userId) {
  const items = await CartItem.find({ user: userId });
  return items.map((item) => ({ productId: item.productId, variantId: item.variantId, qty: item.qty }));
}

async function findVariant(productId, variantId) {
  const product = await Product.findOne({ slug: productId });
  if (!product) throw ApiError.badRequest('Choose a size and colour that is available.');
  const variant = product.variants.id(variantId) || product.variants.find((item) => item.barcode === variantId);
  if (!variant) throw ApiError.badRequest('Choose a size and colour that is available.');
  return { product, variant };
}

async function addToCart(userId, { productId, variantId, qty = 1 }) {
  const amount = Math.max(1, Number(qty) || 1);
  const { variant } = await findVariant(productId, variantId);
  if (variant.stock < 1) throw ApiError.badRequest('This size and colour is out of stock.');
  const existing = await CartItem.findOne({ user: userId, variantId: String(variant._id) });
  const nextQty = (existing?.qty || 0) + amount;
  if (nextQty > variant.stock) throw ApiError.badRequest(`Only ${variant.stock} left in ${variant.size} / ${variant.color}.`);
  if (existing) {
    existing.qty = nextQty;
    await existing.save();
  } else {
    await CartItem.create({ user: userId, productId, variantId: String(variant._id), qty: amount });
  }
  return getCart(userId);
}

async function setCartQty(userId, variantId, qty) {
  if (Number(qty) <= 0) {
    await CartItem.deleteOne({ user: userId, variantId });
    return getCart(userId);
  }
  const line = await CartItem.findOne({ user: userId, variantId });
  if (!line) throw ApiError.notFound('Cart item not found.');
  const { variant } = await findVariant(line.productId, variantId);
  if (Number(qty) > variant.stock) throw ApiError.badRequest(`Only ${variant.stock} left.`);
  line.qty = Number(qty);
  await line.save();
  return getCart(userId);
}

async function clearCart(userId) {
  await CartItem.deleteMany({ user: userId });
  return [];
}

async function getWishlist(userId) {
  const items = await Wishlist.find({ user: userId });
  return items.map((item) => item.productId);
}

async function toggleWishlist(userId, productId) {
  const existing = await Wishlist.findOne({ user: userId, productId });
  if (existing) await existing.deleteOne();
  else await Wishlist.create({ user: userId, productId });
  return getWishlist(userId);
}

async function cartLines(userId) {
  const cart = await CartItem.find({ user: userId });
  const lines = [];
  for (const line of cart) {
    const { product, variant } = await findVariant(line.productId, line.variantId);
    if (variant.stock < line.qty) {
      throw ApiError.badRequest(`${product.name} (${variant.size}, ${variant.color}) does not have enough stock.`);
    }
    lines.push({
      productId: product.slug,
      variantId: String(variant._id),
      name: product.name,
      category: product.category,
      branch: product.branch || 'srkvibes',
      barcode: variant.barcode,
      size: variant.size,
      color: variant.color,
      qty: line.qty,
      price: variant.price,
    });
  }
  return lines;
}

async function createCheckout(user, address) {
  if (!address?.fullName || !address?.phone || !address?.address || !address?.city || !address?.pincode) {
    throw ApiError.badRequest('Please fill name, phone, address, city and pincode.');
  }
  const items = await cartLines(user._id);
  if (!items.length) throw ApiError.badRequest('Your cart is empty.');
  const wanted = String(address.branch || '').trim();
  const checkoutItems = wanted ? items.filter((item) => (item.branch || 'srkvibes') === wanted) : items;
  if (!checkoutItems.length) throw ApiError.badRequest('Your cart is empty.');

  const groups = new Map();
  checkoutItems.forEach((item) => {
    const branch = item.branch || 'srkvibes';
    if (!groups.has(branch)) groups.set(branch, []);
    groups.get(branch).push(item);
  });

  const payByBranch = new Map();
  for (const branch of groups.keys()) {
    const pay = await paymentForBranch(branch);
    if (!pay.upiId && !pay.paymentQrUrl) {
      throw ApiError.badRequest(`Add the UPI ID for ${pay.name} in that branch admin Settings so checkout can show this branch QR.`);
    }
    if (pay.upiId && !/^[\w.\-]{2,}@[a-zA-Z]{2,}$/.test(pay.upiId)) {
      throw ApiError.badRequest(`The UPI ID for ${pay.name} should look like name@bank.`);
    }
    payByBranch.set(branch, pay);
  }

  const orders = [];
  const payments = [];
  for (const [branch, branchItems] of groups) {
    const pay = payByBranch.get(branch);
    const subtotal = branchItems.reduce((sum, item) => sum + item.price * item.qty, 0);
    const shipping = subtotal > 2000 ? 0 : 49;
    const orderNumber = `#${await nextNumber('order', 'SRKV', 4)}`;
    const order = await Order.create({
      orderNumber,
      user: user._id,
      customer: address.fullName,
      email: address.email || user.email,
      phone: address.phone,
      amount: subtotal + shipping,
      shipping,
      status: 'Awaiting payment',
      paymentStatus: 'pending',
      channel: 'Online',
      branch,
      items: branchItems,
      address,
      date: today(),
    });
    await Payment.create({
      order: orderNumber,
      amount: order.amount,
      method: 'UPI QR',
      status: 'Pending',
      date: today(),
    });
    let qrUrl = pay.paymentQrUrl || '';
    let upiUrl = '';
    if (pay.upiId) {
      const query = [
        ['pa', pay.upiId],
        ['pn', pay.upiName || pay.name],
        ['am', Number(order.amount).toFixed(2)],
        ['cu', 'INR'],
        ['tn', order.orderNumber.replace('#', '')],
      ].map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
      upiUrl = `upi://pay?${query}`;
      qrUrl = await QRCode.toDataURL(upiUrl, { margin: 1, width: 360, errorCorrectionLevel: 'M' });
    }
    orders.push(serializeOrder(order));
    payments.push({
      qrUrl,
      upiUrl,
      amountFilled: Boolean(upiUrl),
      amount: order.amount,
      orderId: order.orderNumber,
      branch,
      branchName: pay.name,
    });
  }
  return {
    order: orders[0],
    payment: payments[0],
    orders,
    payments,
  };
}

async function findOwnedOrder(user, orderId) {
  const order = await Order.findOne({ orderNumber: orderId, user: user._id });
  if (!order) throw ApiError.notFound('Order not found.');
  return order;
}

async function applySuccess(order, paymentId) {
  if (order.paymentStatus === 'success') return order;
  for (const item of order.items) {
    const product = await Product.findOne({ slug: item.productId });
    const variant = product?.variants.id(item.variantId);
    if (!product || !variant || variant.stock < item.qty) {
      throw ApiError.badRequest(`${item.name} (${item.size}, ${item.color}) does not have enough stock.`);
    }
  }
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, paymentStatus: 'pending' },
    { paymentStatus: 'success', status: 'Paid', utr: paymentId || order.utr },
    { new: true }
  );
  if (!updated) return Order.findById(order._id);
  for (const item of updated.items) {
    const product = await Product.findOne({ slug: item.productId });
    const variant = product?.variants.id(item.variantId);
    if (variant) {
      variant.stock -= item.qty;
      await product.save();
    }
  }
  await Payment.updateOne({ order: updated.orderNumber }, { status: 'Success', method: 'UPI QR', utr: updated.utr || '' });
  if (updated.user) {
    const productIds = updated.items.map((item) => item.productId);
    await CartItem.deleteMany({ user: updated.user, productId: { $in: productIds } });
  }
  return updated;
}

async function applyFailure(order) {
  if (order.paymentStatus !== 'pending') return order;
  const updated = await Order.findOneAndUpdate(
    { _id: order._id, paymentStatus: 'pending' },
    { paymentStatus: 'failed', status: 'Payment failed' },
    { new: true }
  );
  if (updated) await Payment.updateOne({ order: updated.orderNumber }, { status: 'Failed' });
  return updated || order;
}

async function paymentStatus(user, orderId) {
  const order = await findOwnedOrder(user, orderId);
  return {
    ok: order.paymentStatus === 'success',
    pending: order.paymentStatus === 'pending',
    order: serializeOrder(order),
  };
}

async function submitUtr(user, orderId, utr) {
  const order = await findOwnedOrder(user, orderId);
  if (order.paymentStatus !== 'pending') throw ApiError.badRequest('This payment is already closed.');
  const reference = String(utr || '').trim().toUpperCase();
  if (!/^[A-Z0-9]{8,22}$/.test(reference)) throw ApiError.badRequest('Enter the UTR shown in PhonePe or GPay.');
  const duplicate = await Order.findOne({ utr: reference, orderNumber: { $ne: order.orderNumber } });
  if (duplicate) throw ApiError.badRequest('This UTR is already used on another order.');
  order.utr = reference;
  await order.save();
  await Payment.updateOne({ order: order.orderNumber }, { utr: reference });
  return paymentStatus(user, orderId);
}

function rupeePaise(value) {
  const amount = Number(String(value ?? '').replace(/[^\d.]/g, ''));
  if (!Number.isFinite(amount)) return null;
  return Math.round(amount * 100);
}

async function confirmQrPayment(orderId, received, shopUtr, paidAmount, admin) {
  const order = await Order.findOne({ orderNumber: orderId });
  if (!order) throw ApiError.notFound('Order not found.');
  if (admin) assertBranch(admin, order.branch || 'srkvibes');
  if (order.paymentStatus !== 'pending') throw ApiError.badRequest('This payment is already closed.');
  if (received && !order.utr) throw ApiError.badRequest('The customer has not submitted a UTR yet.');
  if (received) {
    const seen = String(shopUtr || '').trim().toUpperCase();
    if (!/^[A-Z0-9]{8,22}$/.test(seen)) throw ApiError.badRequest('Enter the UTR shown in your PhonePe or GPay.');
    if (seen !== order.utr) {
      throw ApiError.badRequest('This UTR does not match the customer reference. The order stays unpaid and stock is unchanged.');
    }
    const receivedPaise = rupeePaise(paidAmount);
    const duePaise = Math.round(Number(order.amount) * 100);
    if (receivedPaise == null) throw ApiError.badRequest('Enter the amount shown in your PhonePe or GPay.');
    if (receivedPaise !== duePaise) {
      throw ApiError.badRequest(`The payment app shows ₹${(receivedPaise / 100).toFixed(2)}. This order is ₹${(duePaise / 100).toFixed(2)}. The order stays unpaid and stock is unchanged.`);
    }
    const saved = await applySuccess(order, order.utr);
    return { ok: true, order: serializeOrder(saved) };
  }
  const failed = await applyFailure(order);
  return { ok: false, order: serializeOrder(failed) };
}

async function myOrders(userId) {
  const orders = await Order.find({ user: userId }).sort({ createdAt: -1 });
  return orders.map(serializeOrder);
}

function orderFilter(admin) {
  const branch = scopedBranch(admin);
  return branch ? { branch } : {};
}

async function adminOrders(admin) {
  const orders = await Order.find(orderFilter(admin)).sort({ createdAt: -1 });
  return orders.map(serializeOrder);
}

async function updateOrderStatus(id, status, admin) {
  const existing = await Order.findOne({ orderNumber: id });
  if (!existing) throw ApiError.notFound('Order not found.');
  assertBranch(admin, existing.branch || 'srkvibes');
  existing.status = status;
  await existing.save();
  return serializeOrder(existing);
}

async function adminPayments(admin) {
  const branch = scopedBranch(admin);
  if (!branch) {
    const payments = await Payment.find().sort({ createdAt: -1 });
    return payments.map(serializePayment);
  }
  const orders = await Order.find({ branch }).select('orderNumber');
  const ids = orders.map((order) => order.orderNumber);
  const payments = await Payment.find({ order: { $in: ids } }).sort({ createdAt: -1 });
  return payments.map(serializePayment);
}

async function adminCustomers(admin) {
  const branch = scopedBranch(admin);
  let users = await User.find({ role: 'user' }).sort({ createdAt: -1 });
  if (branch) {
    const buyerIds = await Order.distinct('user', { branch, user: { $ne: null } });
    const allowed = new Set(buyerIds.map((id) => String(id)));
    users = users.filter((user) => allowed.has(String(user._id)));
  }
  const result = [];
  for (const user of users) {
    const orders = await Order.countDocuments({ user: user._id, paymentStatus: 'success', ...(branch ? { branch } : {}) });
    result.push({
      id: String(user._id),
      name: user.name,
      email: user.email,
      phone: user.phone || '',
      orders,
    });
  }
  return result;
}

async function createOfflineBill({ customer, phone, items, note }, admin) {
  if (!items?.length) throw ApiError.badRequest('Scan or enter at least one barcode.');
  const packed = [];
  for (const item of items) {
    const barcode = String(item.barcode || '').trim();
    const product = await Product.findOne({ 'variants.barcode': new RegExp(`^${barcode.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
    const variant = product?.variants.find((entry) => entry.barcode.toLowerCase() === barcode.toLowerCase());
    if (!product || !variant) throw ApiError.badRequest(`Unknown barcode ${barcode}.`);
    if (admin && !isSuper(admin) && (product.branch || 'srkvibes') !== admin.branch) {
      throw ApiError.badRequest(`Barcode ${item.barcode} belongs to another branch.`);
    }
    if (variant.stock < item.qty) throw ApiError.badRequest(`${product.name} (${variant.size}) only has ${variant.stock} left.`);
    packed.push({
      productId: product.slug,
      variantId: String(variant._id),
      name: product.name,
      category: product.category,
      barcode: variant.barcode,
      size: variant.size,
      color: variant.color,
      qty: Number(item.qty),
      price: variant.price,
    });
  }
  const productBranches = [];
  for (const item of packed) {
    const product = await Product.findOne({ slug: item.productId });
    productBranches.push(product?.branch || 'srkvibes');
  }
  const uniqueBranches = [...new Set(productBranches)];
  if (uniqueBranches.length !== 1) throw ApiError.badRequest('An offline bill can include gifts from one branch only.');
  const branch = uniqueBranches[0];
  if (admin) assertBranch(admin, branch);
  for (const item of packed) {
    const product = await Product.findOne({ slug: item.productId });
    const variant = product.variants.id(item.variantId);
    variant.stock -= item.qty;
    await product.save();
  }
  const subtotal = packed.reduce((sum, item) => sum + item.price * item.qty, 0);
  const billNumber = await nextNumber('bill', 'OFF', 4);
  const bill = await OfflineBill.create({
    billNumber,
    customer: customer || 'Walk-in',
    phone: phone || '',
    note: note || '',
    items: packed,
    subtotal,
    total: subtotal,
    date: nowStamp(),
    branch,
  });
  await Order.create({
    orderNumber: `#${billNumber}`,
    customer: bill.customer,
    phone: bill.phone,
    amount: bill.total,
    status: 'Delivered',
    paymentStatus: 'success',
    channel: 'Offline',
    branch,
    items: packed,
    date: today(),
  });
  await Payment.create({
    order: `#${billNumber}`,
    amount: bill.total,
    method: 'Cash',
    status: 'Success',
    date: today(),
  });
  return serializeBill(bill);
}

async function listBills(admin) {
  const bills = await OfflineBill.find(orderFilter(admin)).sort({ createdAt: -1 });
  return bills.map(serializeBill);
}

async function updateSettings(body) {
  const setting = await getSettingsDoc();
  const fields = ['websiteName', 'logoName', 'primaryColor', 'whatsapp', 'email', 'phone', 'address', 'upiId', 'upiName'];
  fields.forEach((field) => {
    if (body[field] != null) setting[field] = body[field];
  });
  if (body.showPrices != null) setting.showPrices = body.showPrices === true || body.showPrices === 'true';
  await setting.save();
  if (body.upiId != null || body.upiName != null) {
    const { Branch } = require('../models');
    await Branch.updateOne(
      { slug: 'srkvibes' },
      { $set: { upiId: setting.upiId || '', upiName: setting.upiName || '' } }
    );
  }
  return serializeSettings(setting);
}

async function savePaymentQr(file) {
  if (!file?.path) throw ApiError.badRequest('Upload a QR code image.');
  const setting = await getSettingsDoc();
  setting.paymentQrUrl = file.path;
  setting.paymentQrPublicId = file.filename;
  await setting.save();
  const { Branch } = require('../models');
  await Branch.updateOne(
    { slug: 'srkvibes' },
    { $set: { paymentQrUrl: file.path, paymentQrPublicId: file.filename } }
  );
  return serializeSettings(setting);
}

async function saveStoreImage(field, file) {
  if (!file?.path) throw ApiError.badRequest('Upload an image.');
  const setting = await getSettingsDoc();
  setting[field] = file.path;
  await setting.save();
  return serializeSettings(setting);
}

module.exports = {
  getPublicStore,
  listPortfolios,
  savePortfolio,
  deletePortfolio,
  getCart,
  addToCart,
  setCartQty,
  clearCart,
  getWishlist,
  toggleWishlist,
  createCheckout,
  paymentStatus,
  submitUtr,
  confirmQrPayment,
  myOrders,
  adminOrders,
  updateOrderStatus,
  adminPayments,
  adminCustomers,
  createOfflineBill,
  listBills,
  updateSettings,
  savePaymentQr,
  saveStoreImage,
  getSettingsDoc,
};

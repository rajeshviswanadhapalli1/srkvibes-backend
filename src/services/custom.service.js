const ApiError = require('../utils/ApiError');
const { CustomOrder, Branch, Category } = require('../models');
const { serializeCustomOrder } = require('../utils/serialize');
const { pageParams, pageResult } = require('../utils/page');
const { seesAllBranches, assertBranch, scopedBranch } = require('./branch.service');
const { saveBillRecord, billAmounts } = require('./commerce.service');
const { Counter } = require('../models');

async function nextCustomNumber() {
  const counter = await Counter.findOneAndUpdate(
    { key: 'custom' },
    { $inc: { value: 1 } },
    { new: true, upsert: true }
  );
  return `CUS${String(counter.value).padStart(4, '0')}`;
}

function money(value) {
  return Math.round(Number(value) * 100) / 100;
}

function orderBranch(admin, requested) {
  if (seesAllBranches(admin)) return String(requested || admin.branch || 'srkvibes').trim() || 'srkvibes';
  if (!admin?.branch) throw ApiError.forbidden('This admin is not attached to a branch.');
  return admin.branch;
}

async function listCustomOrders(admin, date, query = {}) {
  const { skip, limit } = pageParams(query, { defaultLimit: 40 });
  const filter = {};
  const branch = scopedBranch(admin);
  if (branch) filter.branch = branch;
  if (date) filter.dueDate = date;
  const [orders, total] = await Promise.all([
    CustomOrder.find(filter).sort({ dueDate: 1, createdAt: -1 }).skip(skip).limit(limit),
    CustomOrder.countDocuments(filter),
  ]);
  return pageResult(orders.map(serializeCustomOrder), total, skip, limit);
}

async function customDates(admin) {
  const filter = {};
  const branch = scopedBranch(admin);
  if (branch) filter.branch = branch;
  const rows = await CustomOrder.aggregate([
    { $match: filter },
    { $group: { _id: '$dueDate', count: { $sum: 1 }, open: { $sum: { $cond: [{ $ne: ['$status', 'Delivered'] }, 1, 0] } } } },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((row) => ({ date: row._id, count: row.count, open: row.open }));
}

async function createCustomOrder(body, file, admin) {
  const customer = String(body.customer || '').trim();
  const itemName = String(body.itemName || '').trim();
  const dueDate = String(body.dueDate || '').trim();
  const total = money(body.total);
  const advance = money(body.advance);
  if (!customer) throw ApiError.badRequest('Enter the customer name.');
  if (!itemName) throw ApiError.badRequest('Enter the custom item, such as a photo frame.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) throw ApiError.badRequest('Choose the date to give this item.');
  if (!Number.isFinite(total) || total <= 0) throw ApiError.badRequest('Enter the full amount.');
  if (!Number.isFinite(advance) || advance < 0) throw ApiError.badRequest('Enter the advance amount.');
  if (advance > total) throw ApiError.badRequest('Advance cannot be more than the full amount.');
  const category = await Category.findOne({ slug: String(body.category || '').trim() });
  if (!category) throw ApiError.badRequest('Choose a category for this custom item.');
  const branchSlug = orderBranch(admin, body.branch);
  const branch = await Branch.findOne({ slug: branchSlug });
  if (!branch) throw ApiError.badRequest('Choose a branch for this custom order.');
  const remaining = money(total - advance);
  const orderNumber = await nextCustomNumber();
  let advanceBill = '';
  if (advance > 0) {
    const bill = await saveBillRecord({
      customer,
      phone: body.phone || '',
      note: `Custom order ${orderNumber} advance. Remaining ${remaining}.`,
      items: [{
        productId: orderNumber,
        variantId: 'custom',
        name: itemName,
        category: category.slug,
        barcode: orderNumber,
        size: 'Custom',
        color: 'Made to order',
        qty: 1,
        price: advance,
      }],
      amounts: billAmounts(advance, advance),
      branch: branch.slug,
      kind: 'custom-advance',
      customOrder: orderNumber,
      paymentMethod: body.paymentMethod,
    });
    advanceBill = bill.id;
  }
  const order = await CustomOrder.create({
    orderNumber,
    customer,
    phone: String(body.phone || '').trim(),
    itemName,
    category: category.slug,
    image: file?.path || '',
    imagePublicId: file?.filename || '',
    details: String(body.details || '').trim(),
    total,
    advance,
    remaining,
    dueDate,
    status: 'Booked',
    advanceBill,
    branch: branch.slug,
    note: String(body.note || '').trim(),
  });
  return serializeCustomOrder(order);
}

async function updateCustomOrder(id, body, admin) {
  const order = await CustomOrder.findOne({ orderNumber: id });
  if (!order) throw ApiError.notFound('Custom order not found.');
  assertBranch(admin, order.branch || 'srkvibes');
  if (body.status === 'Ready' && order.status === 'Booked') {
    order.status = 'Ready';
    await order.save();
    return serializeCustomOrder(order);
  }
  if (body.status === 'Delivered') {
    if (order.status === 'Delivered') throw ApiError.badRequest('This custom item is already given.');
    if (order.remaining > 0 && !order.balanceBill) {
      const bill = await saveBillRecord({
        customer: order.customer,
        phone: order.phone,
        note: `Custom order ${order.orderNumber} remaining amount.`,
        items: [{
          productId: order.orderNumber,
          variantId: 'custom-balance',
          name: order.itemName,
          category: order.category || 'custom',
          barcode: order.orderNumber,
          size: 'Custom',
          color: 'Balance',
          qty: 1,
          price: order.remaining,
        }],
        amounts: billAmounts(order.remaining, order.remaining),
        branch: order.branch,
        kind: 'custom-balance',
        customOrder: order.orderNumber,
        paymentMethod: body.paymentMethod,
      });
      order.balanceBill = bill.id;
      order.remaining = 0;
    }
    order.status = 'Delivered';
    await order.save();
    return serializeCustomOrder(order);
  }
  throw ApiError.badRequest('Choose Ready or Give item.');
}

module.exports = {
  listCustomOrders,
  customDates,
  createCustomOrder,
  updateCustomOrder,
};

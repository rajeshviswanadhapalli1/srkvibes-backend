const ExcelJS = require('exceljs');
const ApiError = require('../utils/ApiError');
const { Order, OfflineBill, Expense, Payment } = require('../models');
const { scopedBranch, assertBranch, seesAllBranches } = require('./branch.service');
const { serializeExpense } = require('../utils/serialize');
const { rangeFor, istDay, istStamp, payMethod } = require('../utils/ist');

function branchFilter(admin, query = {}) {
  const scoped = scopedBranch(admin);
  if (scoped) return { branch: scoped };
  const branch = String(query.branch || '').trim();
  return branch && branch !== 'all' ? { branch } : {};
}

function money(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function methodLabel(value) {
  return String(value || '').toUpperCase().includes('UPI') ? 'UPI' : 'Cash';
}

function itemLines(items = []) {
  return (items || []).map((item) => {
    const qty = Number(item.qty) || 0;
    const price = money(item.price);
    return {
      name: item.name || '',
      category: item.category || '',
      size: item.size || '',
      color: item.color || '',
      barcode: item.barcode || '',
      qty,
      price,
      lineTotal: money(price * qty),
    };
  });
}

function itemsText(items = []) {
  return itemLines(items).map((item) => {
    const bits = [item.name, item.size || '-', item.color || '-'].filter(Boolean);
    const barcode = item.barcode || 'No barcode';
    return `${bits.join(' · ')} × ${item.qty} · ${barcode} · ${item.price} · ${item.lineTotal}`;
  }).join('\n');
}

function addressText(address = {}) {
  return [address.fullName, address.phone, address.email, address.address, address.city, address.pincode]
    .map((value) => String(value || '').trim())
    .filter(Boolean)
    .join(', ');
}

function kindLabel(value) {
  if (value === 'custom-advance') return 'Custom advance';
  if (value === 'custom-balance') return 'Custom balance';
  return 'Sale';
}

function styleHeader(sheet) {
  sheet.getRow(1).font = { bold: true };
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
  if (sheet.columnCount > 0) {
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: 1, column: sheet.columnCount },
    };
  }
}

function moneyColumns(sheet, keys) {
  keys.forEach((key) => {
    const column = sheet.getColumn(key);
    if (column) column.numFmt = '#,##0.00';
  });
}

function wrapColumns(sheet, keys) {
  keys.forEach((key) => {
    const column = sheet.getColumn(key);
    if (column) column.alignment = { wrapText: true, vertical: 'top' };
  });
}

function openOnFirstSheet(book) {
  book.views = [{ activeTab: 0, firstSheet: 0, visibility: 'visible' }];
}

const EXPENSE_LABEL = {
  received: 'Cash received',
  given: 'Cash given',
  taken: 'Cash taken',
};

async function listBillRows(admin, query = {}) {
  const range = rangeFor(query.period, query.period === 'month' ? query.month : query.date);
  const filter = {
    ...branchFilter(admin, query),
    createdAt: { $gte: range.start, $lt: range.end },
  };
  const channel = String(query.channel || 'all').toLowerCase();
  const [orders, bills] = await Promise.all([
    channel === 'offline' ? [] : Order.find({ ...filter, channel: 'Online', paymentStatus: 'success' }).sort({ createdAt: -1 }),
    channel === 'online' ? [] : OfflineBill.find(filter).sort({ createdAt: -1 }),
  ]);
  const payments = orders.length
    ? await Payment.find({ order: { $in: orders.map((order) => order.orderNumber) } })
    : [];
  const paymentByOrder = new Map(payments.map((payment) => [payment.order, payment]));
  const rows = [
    ...orders.map((order) => {
      const payment = paymentByOrder.get(order.orderNumber);
      const shipping = money(order.shipping);
      const amount = money(order.amount);
      const lines = itemLines(order.items);
      return {
        id: order.orderNumber,
        date: istStamp(order.createdAt),
        day: istDay(order.createdAt),
        channel: 'Online',
        kind: 'Sale',
        customOrder: '',
        customer: order.customer,
        email: order.email || order.address?.email || '',
        phone: order.phone || '',
        paymentMethod: methodLabel(payment?.method || 'UPI'),
        utr: payment?.utr || order.utr || '',
        status: order.status || '',
        paymentStatus: order.paymentStatus || '',
        subtotal: money(amount - shipping),
        givenPrice: money(amount - shipping),
        discount: 0,
        shipping,
        amount,
        branch: order.branch || 'srkvibes',
        address: addressText(order.address),
        note: '',
        items: itemsText(order.items),
        itemLines: lines,
      };
    }),
    ...bills.map((bill) => {
      const amount = money(bill.total);
      const lines = itemLines(bill.items);
      return {
        id: bill.billNumber,
        date: bill.date || istStamp(bill.createdAt),
        day: istDay(bill.createdAt),
        channel: 'Offline',
        kind: kindLabel(bill.kind),
        customOrder: bill.customOrder || '',
        customer: bill.customer,
        email: '',
        phone: bill.phone || '',
        paymentMethod: bill.paymentMethod === 'UPI' ? 'UPI' : 'Cash',
        utr: '',
        status: 'Delivered',
        paymentStatus: 'success',
        subtotal: money(bill.subtotal || amount),
        givenPrice: money(bill.givenPrice || amount),
        discount: money(bill.discount),
        shipping: 0,
        amount,
        branch: bill.branch || 'srkvibes',
        address: '',
        note: bill.note || '',
        items: itemsText(bill.items),
        itemLines: lines,
      };
    }),
  ].sort((a, b) => String(b.day).localeCompare(String(a.day)) || String(b.id).localeCompare(String(a.id)));

  const summary = rows.reduce((acc, row) => {
    acc.count += 1;
    acc.total += row.amount;
    if (row.channel === 'Online') acc.online += row.amount;
    else acc.offline += row.amount;
    if (row.paymentMethod === 'UPI') acc.upi += row.amount;
    else acc.cash += row.amount;
    return acc;
  }, { count: 0, total: 0, online: 0, offline: 0, upi: 0, cash: 0 });

  Object.keys(summary).forEach((key) => {
    if (key !== 'count') summary[key] = money(summary[key]);
  });

  return { range, rows, summary };
}

async function billsReport(admin, query = {}) {
  const { range, rows, summary } = await listBillRows(admin, query);
  return {
    period: range.period,
    value: range.value,
    summary,
    bills: rows,
    total: rows.length,
  };
}

async function billsWorkbook(admin, query = {}) {
  const { range, rows, summary } = await listBillRows(admin, query);
  const channel = String(query.channel || 'all').toLowerCase();
  const book = new ExcelJS.Workbook();
  book.creator = 'SRK Vibes';

  const sheet = book.addWorksheet('Bills');
  sheet.columns = [
    { header: 'Bill', key: 'id', width: 16 },
    { header: 'Date', key: 'date', width: 24 },
    { header: 'Channel', key: 'channel', width: 12 },
    { header: 'Type', key: 'kind', width: 16 },
    { header: 'Custom order', key: 'customOrder', width: 16 },
    { header: 'Customer', key: 'customer', width: 22 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Email', key: 'email', width: 26 },
    { header: 'Address', key: 'address', width: 36 },
    { header: 'Note', key: 'note', width: 32 },
    { header: 'Items', key: 'items', width: 56 },
    { header: 'Payment', key: 'paymentMethod', width: 12 },
    { header: 'UTR', key: 'utr', width: 20 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Actual', key: 'subtotal', width: 14 },
    { header: 'Given', key: 'givenPrice', width: 14 },
    { header: 'Reduced', key: 'discount', width: 14 },
    { header: 'Shipping', key: 'shipping', width: 12 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Branch', key: 'branch', width: 16 },
  ];
  rows.forEach((row) => sheet.addRow(row));
  const totalRow = sheet.addRow({
    id: 'Total',
    subtotal: money(rows.reduce((sum, row) => sum + row.subtotal, 0)),
    givenPrice: money(rows.reduce((sum, row) => sum + row.givenPrice, 0)),
    discount: money(rows.reduce((sum, row) => sum + row.discount, 0)),
    shipping: money(rows.reduce((sum, row) => sum + row.shipping, 0)),
    amount: summary.total,
  });
  totalRow.font = { bold: true };
  styleHeader(sheet);
  moneyColumns(sheet, ['subtotal', 'givenPrice', 'discount', 'shipping', 'amount']);
  wrapColumns(sheet, ['address', 'note', 'items']);

  const itemsSheet = book.addWorksheet('Line items');
  itemsSheet.columns = [
    { header: 'Date', key: 'date', width: 24 },
    { header: 'Bill', key: 'id', width: 16 },
    { header: 'Channel', key: 'channel', width: 12 },
    { header: 'Customer', key: 'customer', width: 22 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Product', key: 'name', width: 28 },
    { header: 'Category', key: 'category', width: 18 },
    { header: 'Size', key: 'size', width: 14 },
    { header: 'Color', key: 'color', width: 14 },
    { header: 'Barcode', key: 'barcode', width: 16 },
    { header: 'Qty', key: 'qty', width: 8 },
    { header: 'Price', key: 'price', width: 12 },
    { header: 'Line total', key: 'lineTotal', width: 12 },
    { header: 'Payment', key: 'paymentMethod', width: 12 },
    { header: 'Branch', key: 'branch', width: 16 },
  ];
  rows.forEach((row) => {
    (row.itemLines || []).forEach((item) => {
      itemsSheet.addRow({
        date: row.date,
        id: row.id,
        channel: row.channel,
        customer: row.customer,
        phone: row.phone,
        name: item.name,
        category: item.category,
        size: item.size,
        color: item.color,
        barcode: item.barcode,
        qty: item.qty,
        price: item.price,
        lineTotal: item.lineTotal,
        paymentMethod: row.paymentMethod,
        branch: row.branch,
      });
    });
  });
  styleHeader(itemsSheet);
  moneyColumns(itemsSheet, ['price', 'lineTotal']);

  const summarySheet = book.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Item', key: 'item', width: 28 },
    { header: 'Value', key: 'value', width: 22 },
  ];
  summarySheet.addRows([
    { item: 'Period', value: range.period === 'month' ? 'Month' : 'Day' },
    { item: 'Date', value: range.value },
    { item: 'Channel', value: channel === 'online' ? 'Online' : channel === 'offline' ? 'Offline' : 'All' },
    { item: 'Bills', value: summary.count },
    { item: 'Online amount', value: summary.online },
    { item: 'Offline amount', value: summary.offline },
    { item: 'UPI amount', value: summary.upi },
    { item: 'Cash amount', value: summary.cash },
    { item: 'Total amount', value: summary.total },
  ]);
  styleHeader(summarySheet);
  openOnFirstSheet(book);

  const buffer = await book.xlsx.writeBuffer();
  return {
    filename: `srk-bills-${range.value}.xlsx`,
    buffer,
  };
}

function expenseBranch(admin, body = {}) {
  if (seesAllBranches(admin)) return String(body.branch || admin.branch || 'srkvibes');
  return admin.branch || 'srkvibes';
}

async function listExpenses(admin, query = {}) {
  const range = rangeFor(query.period, query.period === 'month' ? query.month : query.date);
  const filter = {
    ...branchFilter(admin, query),
    createdAt: { $gte: range.start, $lt: range.end },
  };
  const [entries, bills] = await Promise.all([
    Expense.find(filter).sort({ createdAt: -1 }),
    OfflineBill.find({ ...filter, paymentMethod: { $ne: 'UPI' } }),
  ]);
  const totals = entries.reduce((acc, entry) => {
    acc[entry.type] = money((acc[entry.type] || 0) + entry.amount);
    return acc;
  }, { received: 0, given: 0, taken: 0 });
  const cashSales = money(bills.reduce((sum, bill) => sum + (bill.total || 0), 0));
  return {
    period: range.period,
    value: range.value,
    expenses: entries.map(serializeExpense),
    totals: {
      ...totals,
      cashSales,
      counterCash: money(cashSales + totals.received - totals.given - totals.taken),
    },
  };
}

async function createExpense(admin, body = {}) {
  const type = String(body.type || '').trim();
  if (!['received', 'given', 'taken'].includes(type)) {
    throw ApiError.badRequest('Choose cash received, cash given, or cash taken.');
  }
  const amount = money(body.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw ApiError.badRequest('Enter the cash amount.');
  const branch = expenseBranch(admin, body);
  assertBranch(admin, branch);
  const entry = await Expense.create({
    type,
    amount,
    note: String(body.note || '').trim(),
    branch,
    createdBy: admin._id,
    createdByName: admin.name || '',
    date: istStamp(),
  });
  return serializeExpense(entry);
}

async function deleteExpense(admin, id) {
  const entry = await Expense.findById(id);
  if (!entry) throw ApiError.notFound('Expense not found.');
  assertBranch(admin, entry.branch || 'srkvibes');
  await entry.deleteOne();
}

async function expensesWorkbook(admin, query = {}) {
  const report = await listExpenses(admin, query);
  const book = new ExcelJS.Workbook();
  book.creator = 'SRK Vibes';
  const sheet = book.addWorksheet('Expenses');
  sheet.columns = [
    { header: 'Date', key: 'date', width: 24 },
    { header: 'Type', key: 'type', width: 16 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Note', key: 'note', width: 36 },
    { header: 'Branch', key: 'branch', width: 16 },
    { header: 'Entered by', key: 'createdByName', width: 20 },
  ];
  report.expenses.forEach((entry) => sheet.addRow({
    ...entry,
    type: EXPENSE_LABEL[entry.type] || entry.type,
  }));
  styleHeader(sheet);
  moneyColumns(sheet, ['amount']);
  wrapColumns(sheet, ['note']);

  const summary = book.addWorksheet('Summary');
  summary.columns = [
    { header: 'Item', key: 'item', width: 28 },
    { header: 'Value', key: 'value', width: 22 },
  ];
  summary.addRows([
    { item: 'Period', value: report.period === 'month' ? 'Month' : 'Day' },
    { item: 'Date', value: report.value },
    { item: 'Cash sales', value: report.totals.cashSales },
    { item: 'Cash received', value: report.totals.received },
    { item: 'Cash given', value: report.totals.given },
    { item: 'Cash taken', value: report.totals.taken },
    { item: 'Counter cash', value: report.totals.counterCash },
  ]);
  styleHeader(summary);
  openOnFirstSheet(book);
  return {
    filename: `srk-expenses-${report.value}.xlsx`,
    buffer: await book.xlsx.writeBuffer(),
  };
}

module.exports = {
  billsReport,
  billsWorkbook,
  listExpenses,
  createExpense,
  deleteExpense,
  expensesWorkbook,
  payMethod,
};

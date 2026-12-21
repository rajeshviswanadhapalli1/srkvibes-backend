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
    ...orders.map((order) => ({
      id: order.orderNumber,
      date: istStamp(order.createdAt),
      day: istDay(order.createdAt),
      channel: 'Online',
      customer: order.customer,
      phone: order.phone || '',
      amount: money(order.amount),
      paymentMethod: methodLabel(paymentByOrder.get(order.orderNumber)?.method || 'UPI'),
      branch: order.branch || 'srkvibes',
      items: (order.items || []).map((item) => `${item.name} x${item.qty}`).join(', '),
    })),
    ...bills.map((bill) => ({
      id: bill.billNumber,
      date: bill.date || istStamp(bill.createdAt),
      day: istDay(bill.createdAt),
      channel: 'Offline',
      customer: bill.customer,
      phone: bill.phone || '',
      amount: money(bill.total),
      paymentMethod: bill.paymentMethod === 'UPI' ? 'UPI' : 'Cash',
      branch: bill.branch || 'srkvibes',
      items: (bill.items || []).map((item) => `${item.name} x${item.qty}`).join(', '),
    })),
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
  const book = new ExcelJS.Workbook();
  book.creator = 'SRK Vibes';
  const summarySheet = book.addWorksheet('Summary');
  summarySheet.columns = [
    { header: 'Item', key: 'item', width: 28 },
    { header: 'Value', key: 'value', width: 22 },
  ];
  summarySheet.addRows([
    { item: 'Period', value: range.period === 'month' ? 'Month' : 'Day' },
    { item: 'Date', value: range.value },
    { item: 'Bills', value: summary.count },
    { item: 'Online amount', value: summary.online },
    { item: 'Offline amount', value: summary.offline },
    { item: 'UPI amount', value: summary.upi },
    { item: 'Cash amount', value: summary.cash },
    { item: 'Total amount', value: summary.total },
  ]);
  const sheet = book.addWorksheet('Bills');
  sheet.columns = [
    { header: 'Date', key: 'date', width: 24 },
    { header: 'Bill', key: 'id', width: 16 },
    { header: 'Channel', key: 'channel', width: 12 },
    { header: 'Customer', key: 'customer', width: 22 },
    { header: 'Phone', key: 'phone', width: 16 },
    { header: 'Payment', key: 'paymentMethod', width: 12 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Branch', key: 'branch', width: 16 },
    { header: 'Items', key: 'items', width: 40 },
  ];
  rows.forEach((row) => sheet.addRow(row));
  sheet.addRow({});
  sheet.addRow({ customer: 'Total', amount: summary.total });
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
  const sheet = book.addWorksheet('Expenses');
  sheet.columns = [
    { header: 'Date', key: 'date', width: 24 },
    { header: 'Type', key: 'type', width: 14 },
    { header: 'Amount', key: 'amount', width: 12 },
    { header: 'Note', key: 'note', width: 36 },
    { header: 'Branch', key: 'branch', width: 16 },
    { header: 'Entered by', key: 'createdByName', width: 20 },
  ];
  report.expenses.forEach((entry) => sheet.addRow(entry));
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

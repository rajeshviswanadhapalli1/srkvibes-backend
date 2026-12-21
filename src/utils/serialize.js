function productStock(product) {
  return (product.variants || []).reduce((sum, variant) => sum + Number(variant.stock || 0), 0);
}

function serializeUser(user) {
  return {
    id: String(user._id),
    name: user.name,
    email: user.email,
    phone: user.phone || '',
    role: user.role,
    branch: user.branch || '',
    menus: user.role === 'assistant' ? (user.menus || []) : [],
    stockManage: user.role === 'assistant' ? Boolean(user.stockManage) : true,
  };
}

function serializeBranch(branch, { payment = false } = {}) {
  const data = {
    id: branch.slug,
    name: branch.name,
    logo: branch.logo || '',
  };
  if (payment) {
    data.upiId = branch.upiId || '';
    data.upiName = branch.upiName || '';
    data.paymentQrUrl = branch.paymentQrUrl || '';
  }
  return data;
}

function serializeCategory(category) {
  return {
    id: category.slug,
    name: category.name,
    image: category.image || '',
    sizeLabel: category.sizeLabel || 'Size',
    sizes: category.sizes || [],
    colors: (category.colors || []).map((color) => ({ color: color.color, hex: color.hex })),
  };
}

function serializeProduct(product, { staff = false } = {}) {
  const variants = (product.variants || []).map((variant) => {
    const row = {
      id: String(variant._id),
      size: variant.size,
      color: variant.color,
      hex: variant.hex,
      price: variant.price,
      mrp: variant.mrp,
      stock: variant.stock,
      barcode: variant.barcode,
    };
    if (staff) row.staffCode = variant.staffCode || '';
    return row;
  });
  return {
    id: product.slug,
    name: product.name,
    category: product.category,
    branch: product.branch || 'srkvibes',
    description: product.description || '',
    image: product.image || '',
    gallery: product.gallery?.length ? product.gallery : (product.image ? [product.image] : []),
    rating: product.rating || 0,
    reviews: product.reviews || 0,
    variants,
    status: productStock({ variants }) === 0 ? 'Sold Out' : 'Active',
  };
}

function serializeOrder(order) {
  return {
    id: order.orderNumber,
    customer: order.customer,
    email: order.email || '',
    phone: order.phone || '',
    amount: order.amount,
    shipping: order.shipping || 0,
    status: order.status,
    paymentStatus: order.paymentStatus,
    utr: order.utr || '',
    date: order.date,
    channel: order.channel,
    branch: order.branch || 'srkvibes',
    items: order.items || [],
    address: order.address || {},
  };
}

function serializePayment(payment) {
  return {
    date: payment.date,
    order: payment.order,
    amount: payment.amount,
    method: payment.method,
    utr: payment.utr || '',
    status: payment.status,
  };
}

function serializeBill(bill) {
  return {
    id: bill.billNumber,
    customer: bill.customer,
    phone: bill.phone || '',
    items: bill.items || [],
    subtotal: bill.subtotal,
    givenPrice: bill.givenPrice || bill.total,
    discount: bill.discount || 0,
    total: bill.total,
    note: bill.note || '',
    date: bill.date,
    channel: 'Offline',
    kind: bill.kind || 'sale',
    customOrder: bill.customOrder || '',
    paymentMethod: bill.paymentMethod === 'UPI' ? 'UPI' : 'Cash',
    branch: bill.branch || 'srkvibes',
  };
}

function serializeExpense(entry) {
  return {
    id: String(entry._id),
    type: entry.type,
    amount: entry.amount,
    note: entry.note || '',
    branch: entry.branch || 'srkvibes',
    createdByName: entry.createdByName || '',
    date: entry.date,
    createdAt: entry.createdAt,
  };
}

function serializeCustomOrder(order) {
  return {
    id: order.orderNumber,
    customer: order.customer,
    phone: order.phone || '',
    itemName: order.itemName,
    category: order.category || '',
    image: order.image || '',
    details: order.details || '',
    total: order.total,
    advance: order.advance,
    remaining: order.remaining,
    dueDate: order.dueDate,
    status: order.status,
    advanceBill: order.advanceBill || '',
    balanceBill: order.balanceBill || '',
    branch: order.branch || 'srkvibes',
    note: order.note || '',
  };
}

function serializePortfolio(item) {
  return {
    id: String(item._id),
    title: item.title,
    caption: item.caption || '',
    image: item.image || '',
    branch: item.branch,
  };
}

function serializeSettings(setting) {
  return {
    websiteName: setting.websiteName,
    logoName: setting.logoName,
    primaryColor: setting.primaryColor,
    whatsapp: setting.whatsapp,
    email: setting.email,
    phone: setting.phone,
    address: setting.address,
    showPrices: setting.showPrices,
    upiId: setting.upiId || '',
    upiName: setting.upiName || '',
    paymentQrUrl: setting.paymentQrUrl || '',
    heroImage: setting.heroImage || '',
    aboutImage: setting.aboutImage || '',
    loginImage: setting.loginImage || '',
  };
}

function today() {
  return new Date().toLocaleDateString('en-GB').replace(/\//g, '-');
}

function nowStamp() {
  return new Date().toLocaleString('en-IN');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '');
}

module.exports = {
  serializeUser,
  serializeBranch,
  serializeCategory,
  serializeProduct,
  serializeOrder,
  serializePayment,
  serializeBill,
  serializeExpense,
  serializeCustomOrder,
  serializePortfolio,
  serializeSettings,
  today,
  nowStamp,
  slugify,
  productStock,
};

const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, default: '' },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['user', 'admin', 'superadmin', 'assistant'], default: 'user' },
  branch: { type: String, default: '', index: true },
  menus: { type: [String], default: [] },
  stockManage: { type: Boolean, default: false },
}, { timestamps: true });

const branchSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  logo: { type: String, default: '' },
  logoPublicId: { type: String, default: '' },
  upiId: { type: String, default: '' },
  upiName: { type: String, default: '' },
  paymentQrUrl: { type: String, default: '' },
  paymentQrPublicId: { type: String, default: '' },
}, { timestamps: true });

const refreshTokenSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  role: { type: String, enum: ['user', 'admin', 'superadmin', 'assistant'], required: true },
  expiresAt: { type: Date, required: true },
  revokedAt: { type: Date, default: null },
}, { timestamps: true });

const categorySchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  image: { type: String, default: '' },
  imagePublicId: { type: String, default: '' },
  sizeLabel: { type: String, default: 'Size' },
  sizes: { type: [String], default: [] },
  colors: { type: [{ color: String, hex: String }], default: [] },
}, { timestamps: true });

const variantSchema = new mongoose.Schema({
  size: { type: String, required: true },
  color: { type: String, required: true },
  hex: { type: String, default: '#7B1848' },
  price: { type: Number, required: true },
  mrp: { type: Number, required: true },
  stock: { type: Number, required: true, min: 0 },
  barcode: { type: String, required: true, unique: true },
  staffCode: { type: String, default: '' },
}, { _id: true });

const productSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  name: { type: String, required: true },
  branch: { type: String, default: 'srkvibes', index: true },
  category: { type: String, required: true, index: true },
  description: { type: String, default: '' },
  image: { type: String, default: '' },
  imagePublicId: { type: String, default: '' },
  gallery: { type: [String], default: [] },
  rating: { type: Number, default: 4.8 },
  reviews: { type: Number, default: 0 },
  variants: { type: [variantSchema], default: [] },
}, { timestamps: true });

const cartItemSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  productId: { type: String, required: true },
  variantId: { type: String, required: true },
  qty: { type: Number, required: true, min: 1 },
}, { timestamps: true });
cartItemSchema.index({ user: 1, variantId: 1 }, { unique: true });

const wishlistSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  productId: { type: String, required: true },
}, { timestamps: true });
wishlistSchema.index({ user: 1, productId: 1 }, { unique: true });

const orderItemSchema = new mongoose.Schema({
  productId: String,
  variantId: String,
  name: String,
  category: String,
  barcode: String,
  size: String,
  color: String,
  qty: Number,
  price: Number,
}, { _id: false });

const orderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  customer: { type: String, required: true },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  amount: { type: Number, required: true },
  shipping: { type: Number, default: 0 },
  status: { type: String, default: 'Awaiting payment' },
  paymentStatus: { type: String, enum: ['pending', 'success', 'failed'], default: 'pending' },
  utr: { type: String, default: '' },
  channel: { type: String, enum: ['Online', 'Offline'], default: 'Online' },
  branch: { type: String, default: 'srkvibes', index: true },
  items: { type: [orderItemSchema], default: [] },
  address: { type: Object, default: {} },
  date: { type: String, required: true },
}, { timestamps: true });

const paymentSchema = new mongoose.Schema({
  order: { type: String, required: true },
  amount: { type: Number, required: true },
  method: { type: String, default: 'UPI' },
  utr: { type: String, default: '' },
  status: { type: String, enum: ['Pending', 'Success', 'Failed'], default: 'Pending' },
  date: { type: String, required: true },
}, { timestamps: true });

const offlineBillSchema = new mongoose.Schema({
  billNumber: { type: String, required: true, unique: true },
  customer: { type: String, default: 'Walk-in' },
  phone: { type: String, default: '' },
  note: { type: String, default: '' },
  items: { type: [orderItemSchema], default: [] },
  subtotal: { type: Number, required: true },
  givenPrice: { type: Number, default: 0 },
  discount: { type: Number, default: 0 },
  total: { type: Number, required: true },
  date: { type: String, required: true },
  channel: { type: String, default: 'Offline' },
  kind: { type: String, default: 'sale' },
  customOrder: { type: String, default: '' },
  paymentMethod: { type: String, enum: ['UPI', 'Cash'], default: 'Cash' },
  branch: { type: String, default: 'srkvibes', index: true },
}, { timestamps: true });

const expenseSchema = new mongoose.Schema({
  type: { type: String, enum: ['received', 'given', 'taken'], required: true },
  amount: { type: Number, required: true, min: 0 },
  note: { type: String, default: '' },
  branch: { type: String, default: 'srkvibes', index: true },
  createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  createdByName: { type: String, default: '' },
  date: { type: String, required: true },
}, { timestamps: true });

const customOrderSchema = new mongoose.Schema({
  orderNumber: { type: String, required: true, unique: true },
  customer: { type: String, required: true, trim: true },
  phone: { type: String, default: '' },
  itemName: { type: String, required: true, trim: true },
  category: { type: String, default: '' },
  image: { type: String, default: '' },
  imagePublicId: { type: String, default: '' },
  details: { type: String, default: '' },
  total: { type: Number, required: true },
  advance: { type: Number, required: true },
  remaining: { type: Number, required: true },
  dueDate: { type: String, required: true, index: true },
  status: { type: String, enum: ['Booked', 'Ready', 'Delivered'], default: 'Booked' },
  advanceBill: { type: String, default: '' },
  balanceBill: { type: String, default: '' },
  branch: { type: String, default: 'srkvibes', index: true },
  note: { type: String, default: '' },
}, { timestamps: true });

const settingSchema = new mongoose.Schema({
  key: { type: String, default: 'store', unique: true },
  websiteName: { type: String, default: 'SRK Vibes' },
  logoName: { type: String, default: 'SRK Vibes' },
  primaryColor: { type: String, default: '#7B1848' },
  whatsapp: { type: String, default: '' },
  email: { type: String, default: '' },
  phone: { type: String, default: '' },
  address: { type: String, default: '' },
  showPrices: { type: Boolean, default: true },
  upiId: { type: String, default: '' },
  upiName: { type: String, default: '' },
  paymentQrUrl: { type: String, default: '' },
  paymentQrPublicId: { type: String, default: '' },
  heroImage: { type: String, default: '' },
  aboutImage: { type: String, default: '' },
  loginImage: { type: String, default: '' },
}, { timestamps: true });

const faqSchema = new mongoose.Schema({
  q: { type: String, required: true },
  a: { type: String, required: true },
  order: { type: Number, default: 0 },
}, { timestamps: true });

const portfolioSchema = new mongoose.Schema({
  title: { type: String, required: true, trim: true },
  caption: { type: String, default: '' },
  image: { type: String, default: '' },
  imagePublicId: { type: String, default: '' },
  branch: { type: String, required: true, index: true },
}, { timestamps: true });

const collectionSchema = new mongoose.Schema({
  slug: { type: String, required: true, unique: true },
  title: { type: String, required: true },
  image: { type: String, default: '' },
  query: { type: String, default: '' },
}, { timestamps: true });

const counterSchema = new mongoose.Schema({
  key: { type: String, unique: true },
  value: { type: Number, default: 0 },
});

module.exports = {
  User: mongoose.model('User', userSchema),
  Branch: mongoose.model('Branch', branchSchema),
  RefreshToken: mongoose.model('RefreshToken', refreshTokenSchema),
  Category: mongoose.model('Category', categorySchema),
  Product: mongoose.model('Product', productSchema),
  CartItem: mongoose.model('CartItem', cartItemSchema),
  Wishlist: mongoose.model('Wishlist', wishlistSchema),
  Order: mongoose.model('Order', orderSchema),
  Payment: mongoose.model('Payment', paymentSchema),
  OfflineBill: mongoose.model('OfflineBill', offlineBillSchema),
  Expense: mongoose.model('Expense', expenseSchema),
  CustomOrder: mongoose.model('CustomOrder', customOrderSchema),
  Setting: mongoose.model('Setting', settingSchema),
  Faq: mongoose.model('Faq', faqSchema),
  Collection: mongoose.model('Collection', collectionSchema),
  Portfolio: mongoose.model('Portfolio', portfolioSchema),
  Counter: mongoose.model('Counter', counterSchema),
};

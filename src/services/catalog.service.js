const ApiError = require('../utils/ApiError');
const { Category, Product, Counter, Branch } = require('../models');
const { serializeCategory, serializeProduct, slugify } = require('../utils/serialize');
const { isSuper, assertBranch } = require('./branch.service');

async function nextBarcode() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    const counter = await Counter.findOneAndUpdate(
      { key: 'barcode' },
      { $inc: { value: 1 } },
      { new: true, upsert: true }
    );
    const barcode = `SRK${counter.value}`;
    const taken = await Product.exists({ 'variants.barcode': barcode });
    if (!taken) return barcode;
  }
  throw ApiError.badRequest('Could not create a new barcode.');
}

async function listCategories() {
  const categories = await Category.find().sort({ name: 1 });
  return categories.map(serializeCategory);
}

async function listProducts(branch) {
  if (branch === '__none__') return [];
  const filter = branch ? { branch } : {};
  const products = await Product.find(filter).sort({ createdAt: -1 });
  return products.map(serializeProduct);
}

async function getProduct(id) {
  const product = await Product.findOne({ slug: id });
  if (!product) throw ApiError.notFound('This gift is no longer listed.');
  return serializeProduct(product);
}

function parseJson(value, fallback) {
  if (value == null || value === '') return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

async function saveCategory(body, file, existingSlug) {
  const name = String(body.name || '').trim();
  if (!name) throw ApiError.badRequest('Category name is required.');
  const slug = existingSlug || slugify(body.id || name);
  const sizes = parseJson(body.sizes, body.sizes);
  const colors = parseJson(body.colors, body.colors);
  const sizeList = Array.isArray(sizes) ? sizes : String(body.sizes || '').split(',').map((item) => item.trim()).filter(Boolean);
  const colorList = Array.isArray(colors) ? colors : [];
  if (!sizeList.length) throw ApiError.badRequest('Add at least one size.');
  if (!colorList.length) throw ApiError.badRequest('Add at least one colour.');

  const update = {
    slug,
    name,
    sizeLabel: body.sizeLabel || 'Size',
    sizes: sizeList,
    colors: colorList.map((item) => ({ color: item.color, hex: item.hex || '#7B1848' })),
  };
  if (file?.path) {
    update.image = file.path;
    update.imagePublicId = file.filename;
  } else if (!existingSlug && !body.keepImage) {
    throw ApiError.badRequest('Upload a category image.');
  }

  const category = await Category.findOneAndUpdate(
    { slug: existingSlug || slug },
    update,
    { new: true, upsert: true, setDefaultsOnInsert: true }
  );
  return serializeCategory(category);
}

async function saveProduct(body, file, existingSlug, admin) {
  const name = String(body.name || '').trim();
  if (!name) throw ApiError.badRequest('Product name is required.');
  const category = await Category.findOne({ slug: body.category });
  if (!category) throw ApiError.badRequest('Choose a valid category.');
  const variantsInput = parseJson(body.variants, []);
  if (!Array.isArray(variantsInput) || !variantsInput.length) {
    throw ApiError.badRequest('Add at least one size and colour.');
  }

  const existing = existingSlug ? await Product.findOne({ slug: existingSlug }) : null;
  if (existingSlug && !existing) throw ApiError.notFound('Product not found.');
  if (existing) assertBranch(admin, existing.branch || 'srkvibes');
  const branchSlug = isSuper(admin) ? String(body.branch || existing?.branch || '').trim() : admin.branch;
  const branch = await Branch.findOne({ slug: branchSlug });
  if (!branch) throw ApiError.badRequest('Choose a branch for this product.');
  const variants = [];
  for (const item of variantsInput) {
    const found = existing?.variants?.find((variant) => String(variant._id) === String(item.id) || variant.barcode === item.barcode);
    const barcode = found?.barcode || item.barcode || await nextBarcode();
    variants.push({
      _id: found?._id,
      size: item.size,
      color: item.color,
      hex: item.hex || '#7B1848',
      price: Number(item.price) || 0,
      mrp: Number(item.mrp) || Number(item.price) || 0,
      stock: Math.max(0, Number(item.stock) || 0),
      barcode,
    });
  }

  const slug = existingSlug || slugify(body.id || name) || `p${Date.now()}`;
  const update = {
    slug,
    name,
    category: category.slug,
    branch: branch.slug,
    description: body.description || '',
    rating: Number(body.rating) || existing?.rating || 4.8,
    reviews: Number(body.reviews) || existing?.reviews || 0,
    variants,
  };
  if (file?.path) {
    update.image = file.path;
    update.imagePublicId = file.filename;
    update.gallery = [file.path];
  } else if (!existing) {
    throw ApiError.badRequest('Upload a product image.');
  } else {
    update.image = existing.image;
    update.gallery = existing.gallery;
  }

  const product = existing
    ? await Product.findOneAndUpdate({ slug: existingSlug }, update, { new: true })
    : await Product.create(update);
  return serializeProduct(product);
}

async function deleteProduct(id, admin) {
  const product = await Product.findOne({ slug: id });
  if (!product) throw ApiError.notFound('Product not found.');
  assertBranch(admin, product.branch || 'srkvibes');
  await product.deleteOne();
}

async function updateVariantStock(productId, variantId, stock, admin) {
  const product = await Product.findOne({ slug: productId });
  if (!product) throw ApiError.notFound('Product not found.');
  assertBranch(admin, product.branch || 'srkvibes');
  const variant = product.variants.id(variantId) || product.variants.find((item) => item.barcode === variantId);
  if (!variant) throw ApiError.notFound('This size and colour was not found.');
  variant.stock = Math.max(0, Number(stock) || 0);
  await product.save();
  return serializeProduct(product);
}

async function findByBarcode(code, admin) {
  const query = String(code || '').trim().replace(/[\r\n\t]/g, '');
  if (!query) return null;
  const product = await Product.findOne({ 'variants.barcode': new RegExp(`^${query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') });
  if (!product) return null;
  if (admin && !isSuper(admin) && (product.branch || 'srkvibes') !== admin.branch) return null;
  const variant = product.variants.find((item) => item.barcode.toLowerCase() === query.toLowerCase());
  return { product: serializeProduct(product), variant: serializeProduct(product).variants.find((item) => item.barcode === variant.barcode) };
}

module.exports = {
  nextBarcode,
  listCategories,
  listProducts,
  getProduct,
  saveCategory,
  saveProduct,
  deleteProduct,
  updateVariantStock,
  findByBarcode,
};

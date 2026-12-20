const ApiError = require('../utils/ApiError');
const { Category, Product, Counter, Branch } = require('../models');
const { serializeCategory, serializeProduct, slugify } = require('../utils/serialize');
const { pageParams, pageResult, escapeRegex } = require('../utils/page');
const { seesAllBranches, assertBranch, canManageStock } = require('./branch.service');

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

function staffCodeValue(code) {
  return String(code || '').trim().replace(/\s/g, '');
}

function productFilter(query = {}, branch) {
  if (branch === '__none__') return { slug: '__none__' };
  const filter = {};
  const scoped = branch || String(query.branch || '').trim();
  if (scoped) filter.branch = scoped;
  if (query.category) filter.category = String(query.category).trim();
  if (query.ids) {
    const ids = String(query.ids).split(',').map((item) => item.trim()).filter(Boolean);
    if (ids.length) filter.slug = { $in: ids };
  }
  const q = String(query.q || '').trim();
  if (q) {
    const safe = new RegExp(escapeRegex(q), 'i');
    filter.$or = [
      { name: safe },
      { category: safe },
      { branch: safe },
      { 'variants.barcode': safe },
      { 'variants.staffCode': safe },
    ];
  }
  return filter;
}

function productSort(sort) {
  if (sort === 'name') return { name: 1 };
  if (sort === 'price-asc') return { minPrice: 1, createdAt: -1 };
  if (sort === 'price-desc') return { minPrice: -1, createdAt: -1 };
  if (sort === 'popular') return { rating: -1, createdAt: -1 };
  return { createdAt: -1 };
}

async function listProducts(branch, { staff = false, query = {} } = {}) {
  const { skip, limit } = pageParams(query, { defaultLimit: staff ? 24 : 24 });
  const filter = productFilter(query, branch);
  const extra = {};
  const minPrice = query.minPrice !== undefined && query.minPrice !== '' ? Number(query.minPrice) : null;
  const maxPrice = query.maxPrice !== undefined && query.maxPrice !== '' ? Number(query.maxPrice) : null;
  if (Number.isFinite(minPrice)) extra.minPrice = { ...(extra.minPrice || {}), $gte: minPrice };
  if (Number.isFinite(maxPrice)) extra.minPrice = { ...(extra.minPrice || {}), $lte: maxPrice };
  const bands = String(query.bands || '').split(',').map((item) => item.trim()).filter(Boolean);
  if (bands.length) {
    extra.$or = bands.map((band) => {
      if (band === '2000+') return { minPrice: { $gte: 2001 } };
      const [min, max] = band.split('-').map(Number);
      return { minPrice: { $gte: min, $lte: max } };
    });
  }
  if (query.stock === 'in') extra.totalStock = { $gt: 0 };
  if (query.stock === 'out') extra.totalStock = { $lte: 0 };
  if (query.soldout === '1' || query.soldout === 'true') extra.totalStock = { $lte: 0 };

  const pipeline = [
    { $match: filter },
    {
      $addFields: {
        minPrice: { $min: '$variants.price' },
        totalStock: { $sum: '$variants.stock' },
      },
    },
  ];
  if (Object.keys(extra).length) pipeline.push({ $match: extra });
  pipeline.push({
    $facet: {
      items: [
        { $sort: productSort(query.sort) },
        { $skip: skip },
        { $limit: limit },
      ],
      total: [{ $count: 'count' }],
    },
  });

  const [result] = await Product.aggregate(pipeline);
  const items = (result?.items || []).map((product) => serializeProduct(product, { staff }));
  const total = result?.total?.[0]?.count || 0;
  return pageResult(items, total, skip, limit);
}

async function listBarcodes(branch, query = {}) {
  const { skip, limit } = pageParams(query, { defaultLimit: 24 });
  const filter = productFilter(query, branch);
  const pipeline = [
    { $match: filter },
    { $unwind: '$variants' },
    {
      $facet: {
        items: [
          { $sort: { name: 1, 'variants.size': 1, 'variants.color': 1 } },
          { $skip: skip },
          { $limit: limit },
        ],
        total: [{ $count: 'count' }],
      },
    },
  ];
  const [result] = await Product.aggregate(pipeline);
  const items = (result?.items || []).map((row) => {
    const product = serializeProduct({ ...row, variants: [row.variants] }, { staff: true });
    return { id: product.variants[0].id, product: { ...product, variants: undefined }, variant: product.variants[0] };
  });
  return pageResult(items, result?.total?.[0]?.count || 0, skip, limit);
}

async function getProduct(id, { staff = false } = {}) {
  const product = await Product.findOne({ slug: id });
  if (!product) throw ApiError.notFound('This gift is no longer listed.');
  return serializeProduct(product, { staff });
}

async function catalogCounts(branch) {
  const filter = branch && branch !== '__none__' ? { branch } : (branch === '__none__' ? { slug: '__none__' } : {});
  const [products, inStock] = await Promise.all([
    Product.countDocuments(filter),
    Product.countDocuments({ ...filter, 'variants.stock': { $gt: 0 } }),
  ]);
  return { products, inStock };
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
  const branchSlug = seesAllBranches(admin) ? String(body.branch || existing?.branch || '').trim() : admin.branch;
  const branch = await Branch.findOne({ slug: branchSlug });
  if (!branch) throw ApiError.badRequest('Choose a branch for this product.');
  const variants = [];
  for (const item of variantsInput) {
    const found = existing?.variants?.find((variant) => String(variant._id) === String(item.id))
      || existing?.variants?.find((variant) => item.barcode && variant.barcode === item.barcode);
    let barcode = found?.barcode || '';
    if (!barcode || barcode.startsWith('tmp-')) barcode = await nextBarcode();
    const price = Number(item.price) || 0;
    const staffCode = staffCodeValue(item.staffCode || body.code || found?.staffCode || '');
    if (!staffCode) throw ApiError.badRequest('Enter the staff code for every size and colour. The barcode is generated separately.');
    const stock = canManageStock(admin)
      ? Math.max(0, Number(item.stock) || 0)
      : Math.max(0, Number(found?.stock) || 0);
    variants.push({
      _id: found?._id,
      size: item.size,
      color: item.color,
      hex: item.hex || '#7B1848',
      price,
      mrp: Number(item.mrp) || price,
      stock,
      barcode,
      staffCode,
    });
  }

  const seen = new Set();
  for (const variant of variants) {
    if (!variant.barcode || seen.has(variant.barcode) || await Product.exists({ slug: { $ne: existingSlug || '' }, 'variants.barcode': variant.barcode })) {
      variant.barcode = await nextBarcode();
    }
    seen.add(variant.barcode);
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
  return serializeProduct(product, { staff: true });
}

async function deleteProduct(id, admin) {
  const product = await Product.findOne({ slug: id });
  if (!product) throw ApiError.notFound('Product not found.');
  assertBranch(admin, product.branch || 'srkvibes');
  await product.deleteOne();
}

async function updateVariantStock(productId, variantId, stock, admin) {
  if (!canManageStock(admin)) throw ApiError.forbidden('Stock manage is turned off for this account.');
  const product = await Product.findOne({ slug: productId });
  if (!product) throw ApiError.notFound('Product not found.');
  assertBranch(admin, product.branch || 'srkvibes');
  const variant = product.variants.id(variantId) || product.variants.find((item) => item.barcode === variantId);
  if (!variant) throw ApiError.notFound('This size and colour was not found.');
  variant.stock = Math.max(0, Number(stock) || 0);
  await product.save();
  return serializeProduct(product, { staff: true });
}

async function ensureUniqueBarcodes() {
  const products = await Product.find();
  const seen = new Set();
  let changed = 0;
  for (const product of products) {
    let dirty = false;
    for (const variant of product.variants) {
      if (!variant.barcode || seen.has(variant.barcode)) {
        variant.barcode = await nextBarcode();
        dirty = true;
        changed += 1;
      }
      seen.add(variant.barcode);
    }
    if (dirty) await product.save();
  }
  return changed;
}

async function findByBarcode(code, admin) {
  const query = String(code || '').trim().replace(/[\r\n\t]/g, '');
  if (!query) return null;
  const safe = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const product = await Product.findOne({
    $or: [
      { 'variants.barcode': new RegExp(`^${safe}$`, 'i') },
      { 'variants.staffCode': new RegExp(`^${safe}$`, 'i') },
    ],
  });
  if (!product) return null;
  if (admin && !seesAllBranches(admin) && (product.branch || 'srkvibes') !== admin.branch) return null;
  const variant = product.variants.find((item) => item.barcode.toLowerCase() === query.toLowerCase() || String(item.staffCode || '').toLowerCase() === query.toLowerCase());
  const staffProduct = serializeProduct(product, { staff: true });
  return { product: staffProduct, variant: staffProduct.variants.find((item) => item.barcode === variant.barcode) };
}

module.exports = {
  nextBarcode,
  listCategories,
  listProducts,
  listBarcodes,
  getProduct,
  catalogCounts,
  saveCategory,
  saveProduct,
  deleteProduct,
  updateVariantStock,
  findByBarcode,
  ensureUniqueBarcodes,
};

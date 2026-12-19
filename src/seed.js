const bcrypt = require('bcryptjs');
const env = require('./config/env');
const { cloudinary, isConfigured } = require('./config/cloudinary');
const {
  User, Category, Product, Setting, Faq, Collection, Counter,
} = require('./models');
const { ensureBranches } = require('./services/branch.service');

const COLORS = {
  walnut: { color: 'Walnut', hex: '#6B3E2E' },
  black: { color: 'Black', hex: '#1C1C1C' },
  gold: { color: 'Gold', hex: '#C9A04A' },
  white: { color: 'White', hex: '#F4EFE8' },
  blush: { color: 'Blush', hex: '#F3C1D3' },
  maroon: { color: 'Maroon', hex: '#7B1848' },
  brown: { color: 'Brown', hex: '#8D5A3C' },
  cream: { color: 'Cream', hex: '#F6E7D4' },
  pink: { color: 'Pink', hex: '#E48BB6' },
  ivory: { color: 'Ivory', hex: '#F7F1E8' },
  rose: { color: 'Rose', hex: '#C75B7A' },
  ruby: { color: 'Ruby', hex: '#9B2342' },
  classic: { color: 'Classic', hex: '#5C3A2E' },
  red: { color: 'Red', hex: '#C44536' },
  mint: { color: 'Mint', hex: '#7DBfA3' },
};

let barcodeSeq = 100000;

function nextCode() {
  barcodeSeq += 1;
  return `SRK${barcodeSeq}`;
}

function variant(size, swatch, price, mrp, stock) {
  return { size, color: swatch.color, hex: swatch.hex, price, mrp, stock, barcode: nextCode() };
}

function matrix(sizes, swatches, priceFor, stockFor) {
  return sizes.flatMap((size) => swatches.map((swatch) => variant(size, swatch, priceFor(size, swatch), priceFor(size, swatch) + 300, stockFor(size, swatch))));
}

const CATEGORIES = [
  { slug: 'photo-frames', name: 'Photo Frames', sizeLabel: 'Frame size', sizes: ['6×8"', '8×10"', '12×18"', '16×20"'], colors: [COLORS.walnut, COLORS.black, COLORS.gold, COLORS.white], source: 'https://images.unsplash.com/photo-1513519245088-0e12902e35ca?auto=format&fit=crop&w=800&q=80' },
  { slug: 'toys', name: 'Toys & Soft Toys', sizeLabel: 'Toy size', sizes: ['Small', 'Medium', 'Large', 'Extra Large'], colors: [COLORS.brown, COLORS.pink, COLORS.cream, COLORS.maroon], source: 'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=800&q=80' },
  { slug: 'gifts-hampers', name: 'Gifts & Hampers', sizeLabel: 'Hamper size', sizes: ['Standard', 'Premium', 'Luxury'], colors: [COLORS.rose, COLORS.gold, COLORS.ivory], source: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=800&q=80' },
  { slug: 'printing', name: 'Printing & Personalization', sizeLabel: 'Capacity', sizes: ['325 ml', '450 ml'], colors: [COLORS.white, COLORS.pink, COLORS.maroon], source: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=800&q=80' },
  { slug: 'decorations', name: 'Decorations', sizeLabel: 'Size', sizes: ['Regular', 'Large'], colors: [COLORS.gold, COLORS.blush, COLORS.white], source: 'https://images.unsplash.com/photo-1513885535751-8b9238bd345a?auto=format&fit=crop&w=800&q=80' },
  { slug: 'chocolates', name: 'Chocolates', sizeLabel: 'Pack', sizes: ['250 g', '500 g', '1 kg'], colors: [COLORS.classic, COLORS.ruby, COLORS.gold], source: 'https://images.unsplash.com/photo-1549007994-cb92caebd54b?auto=format&fit=crop&w=800&q=80' },
  { slug: 'festival', name: 'Festival Collections', sizeLabel: 'Set', sizes: ['Set of 4', 'Set of 6', 'Set of 12'], colors: [COLORS.gold, COLORS.maroon, COLORS.red], source: 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?auto=format&fit=crop&w=800&q=80' },
];

const framePrice = (size) => ({ '6×8"': 899, '8×10"': 1299, '12×18"': 1699, '16×20"': 2199 }[size]);
const toyPrice = (size) => ({ Small: 499, Medium: 799, Large: 1199, 'Extra Large': 1599 }[size]);
const hamperPrice = (size) => ({ Standard: 1499, Premium: 2199, Luxury: 2999 }[size]);

const PRODUCTS = [
  { slug: 'p1', name: 'Couple Photo Frame', category: 'photo-frames', description: 'A personalized couple frame that turns a favourite photograph into a gift worth keeping.', rating: 4.8, reviews: 120, source: 'https://images.unsplash.com/photo-1516589178581-6cd7833ae3b2?auto=format&fit=crop&w=1200&q=80', variants: matrix(['8×10"', '12×18"'], [COLORS.walnut, COLORS.black, COLORS.gold], framePrice, () => 8) },
  { slug: 'p2', name: 'Family Collage Frame', category: 'photo-frames', description: 'Four-window collage frame for family portraits, weddings and housewarmings.', rating: 4.7, reviews: 86, source: 'https://images.unsplash.com/photo-1529156069898-49953e39b3ac?auto=format&fit=crop&w=1200&q=80', variants: matrix(['8×10"', '16×20"'], [COLORS.walnut, COLORS.white, COLORS.gold], framePrice, () => 6) },
  { slug: 'p3', name: 'LED Memory Frame', category: 'photo-frames', description: 'Warm back-lit frame for nightstands and celebration corners.', rating: 4.6, reviews: 64, source: 'https://images.unsplash.com/photo-1513519245088-0e12902e35ca?auto=format&fit=crop&w=1200&q=80', variants: matrix(['6×8"', '8×10"'], [COLORS.black, COLORS.gold], framePrice, () => 5) },
  { slug: 'p4', name: 'Classic Teddy Bear', category: 'toys', description: 'Soft huggable teddy with a satin bow. Choose a size and colour before you order.', rating: 4.9, reviews: 154, source: 'https://images.unsplash.com/photo-1559454403-b8fb88521f11?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Small', 'Medium', 'Large', 'Extra Large'], [COLORS.brown, COLORS.pink, COLORS.cream], toyPrice, (size) => (size === 'Extra Large' ? 4 : 10)) },
  { slug: 'p5', name: 'Unicorn Plush', category: 'toys', description: 'Pastel unicorn plush for birthdays, returns gifts and kids’ hampers.', rating: 4.8, reviews: 91, source: 'https://images.unsplash.com/photo-1563901935883-cb61f5d3b1c4?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Small', 'Medium', 'Large'], [COLORS.pink, COLORS.cream, COLORS.mint], toyPrice, () => 7) },
  { slug: 'p6', name: 'Bunny Soft Toy', category: 'toys', description: 'Floppy-ear bunny in three sizes, ready to pair with a hamper or photo frame.', rating: 4.7, reviews: 73, source: 'https://images.unsplash.com/photo-1585155770447-2f66e2a397b5?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Small', 'Medium', 'Large'], [COLORS.cream, COLORS.blush, COLORS.white], toyPrice, () => 9) },
  { slug: 'p7', name: 'Wooden Toy Train', category: 'toys', description: 'Smooth wooden train set for toddlers. Pick the carriage length that suits the child.', rating: 4.5, reviews: 48, source: 'https://images.unsplash.com/photo-1596461404969-9ae70f2830c1?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Small', 'Medium'], [COLORS.classic, COLORS.red, COLORS.mint], toyPrice, () => 6) },
  { slug: 'p8', name: 'Gift Hamper Box', category: 'gifts-hampers', description: 'Curated hamper with sweets, a keepsake and festive wrap. Size changes what is packed inside.', rating: 4.7, reviews: 98, source: 'https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Standard', 'Premium', 'Luxury'], [COLORS.rose, COLORS.gold, COLORS.ivory], hamperPrice, () => 8) },
  { slug: 'p9', name: 'Anniversary Keepsake Box', category: 'gifts-hampers', description: 'Romantic box with space for a printed photo, note and a small keepsake.', rating: 4.9, reviews: 77, source: 'https://images.unsplash.com/photo-1518199266791-5375a83190b7?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Standard', 'Premium'], [COLORS.rose, COLORS.maroon, COLORS.gold], hamperPrice, () => 5) },
  { slug: 'p10', name: 'Birthday Surprise Box', category: 'gifts-hampers', description: 'Cake-topper style gift box packed for birthdays, with a colour wrap of your choice.', rating: 4.6, reviews: 69, source: 'https://images.unsplash.com/photo-1464349095431-e9a21285b5f3?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Standard', 'Luxury'], [COLORS.blush, COLORS.gold, COLORS.ivory], hamperPrice, () => 6) },
  { slug: 'p11', name: 'Personalized Mug', category: 'printing', description: 'Photo or name printed on a ceramic mug. Choose capacity and body colour.', rating: 4.6, reviews: 112, source: 'https://images.unsplash.com/photo-1514228742587-6b1558fcca3d?auto=format&fit=crop&w=1200&q=80', variants: matrix(['325 ml', '450 ml'], [COLORS.white, COLORS.pink, COLORS.maroon], (size) => (size === '450 ml' ? 649 : 499), () => 14) },
  { slug: 'p12', name: 'Magic Photo Mug', category: 'printing', description: 'Heat-reveal mug. The photograph appears when the drink is hot.', rating: 4.4, reviews: 54, source: 'https://images.unsplash.com/photo-1495474472287-4d71bcdd2085?auto=format&fit=crop&w=1200&q=80', variants: matrix(['325 ml', '450 ml'], [COLORS.black, COLORS.maroon], (size) => (size === '450 ml' ? 799 : 699), () => 8) },
  { slug: 'p13', name: 'Festive Table Lamp', category: 'decorations', description: 'Soft ambient lamp for living rooms and gift tables.', rating: 4.5, reviews: 41, source: 'https://images.unsplash.com/photo-1513506003901-1e6a229e2d15?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Regular', 'Large'], [COLORS.gold, COLORS.blush], (size) => (size === 'Large' ? 1599 : 1199), () => 4) },
  { slug: 'p14', name: 'Preserved Rose Box', category: 'decorations', description: 'Long-lasting roses arranged in a square gift box.', rating: 4.8, reviews: 88, source: 'https://images.unsplash.com/photo-1455659817273-f96807779a8a?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Regular', 'Large'], [COLORS.rose, COLORS.blush, COLORS.red], (size) => (size === 'Large' ? 1899 : 1299), () => 5) },
  { slug: 'p15', name: 'Festival Chocolate Box', category: 'chocolates', description: 'Assorted chocolates in a festive tin. Pack weight is the size you select.', rating: 4.8, reviews: 130, source: 'https://images.unsplash.com/photo-1549007994-cb92caebd54b?auto=format&fit=crop&w=1200&q=80', variants: matrix(['250 g', '500 g', '1 kg'], [COLORS.classic, COLORS.gold], (size) => ({ '250 g': 599, '500 g': 999, '1 kg': 1699 }[size]), () => 11) },
  { slug: 'p16', name: 'Truffle Gift Tin', category: 'chocolates', description: 'Hand-finished truffles packed for thank-you gifts and festivals.', rating: 4.7, reviews: 62, source: 'https://images.unsplash.com/photo-1481391319762-47dff72954d9?auto=format&fit=crop&w=1200&q=80', variants: matrix(['250 g', '500 g'], [COLORS.ruby, COLORS.classic], (size) => (size === '500 g' ? 1299 : 799), () => 7) },
  { slug: 'p17', name: 'Festival Diya Set', category: 'festival', description: 'Hand-finished diyas. Choose the set size and metal finish.', rating: 4.4, reviews: 39, source: 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?auto=format&fit=crop&w=1200&q=80', variants: [variant('Set of 4', COLORS.gold, 699, 899, 0), variant('Set of 6', COLORS.gold, 899, 1099, 0), variant('Set of 12', COLORS.maroon, 1499, 1799, 3)] },
  { slug: 'p18', name: 'Greeting Card Hamper', category: 'festival', description: 'Cards, a sweet and a small décor piece bundled for festive visits.', rating: 4.5, reviews: 44, source: 'https://images.unsplash.com/photo-1513885535751-8b9238bd345a?auto=format&fit=crop&w=1200&q=80', variants: matrix(['Set of 4', 'Set of 6'], [COLORS.maroon, COLORS.gold], (size) => (size === 'Set of 6' ? 999 : 749), () => 8) },
];

const FAQS = [
  { q: 'How can I place an order?', a: 'Create an account, choose a size and colour, then add the gift to your cart. Checkout is available only after you log in.', order: 1 },
  { q: 'How do I pay?', a: 'Scan the shop QR with PhonePe or GPay and pay the exact order amount. Enter the UTR from the payment app. The order is completed only after that payment is confirmed. Stock changes only after a successful payment.', order: 2 },
  { q: 'Do you offer customization?', a: 'Yes. Frames, mugs and selected hampers can be personalized. Pick the size and colour on the product page before you order.', order: 3 },
  { q: 'What is your return policy?', a: 'Unused items in original packaging can be returned within 7 days. Personalized products are replaced if we made an error.', order: 4 },
  { q: 'How long does delivery take?', a: 'Most orders arrive in 3–5 business days. Metro cities are often faster.', order: 5 },
];

async function downloadImage(url) {
  const response = await fetch(url, { redirect: 'follow' });
  if (!response.ok) return null;
  const type = response.headers.get('content-type') || '';
  if (!type.startsWith('image/')) return null;
  return Buffer.from(await response.arrayBuffer());
}

function uploadBuffer(buffer, folder) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream({ folder, resource_type: 'image' }, (error, result) => {
      if (error) reject(error);
      else resolve(result);
    });
    stream.end(buffer);
  });
}

async function uploadRemote(url, folder, seedKey) {
  if (!isConfigured()) return { url: '', publicId: '' };
  const sources = [url, `https://picsum.photos/seed/${encodeURIComponent(seedKey || folder)}/900/900`].filter(Boolean);
  for (const source of sources) {
    try {
      const buffer = await downloadImage(source);
      if (!buffer) continue;
      const result = await uploadBuffer(buffer, folder);
      return { url: result.secure_url, publicId: result.public_id };
    } catch (error) {
      console.warn(`Image upload skipped for ${seedKey || folder}: ${error.message}`);
    }
  }
  return { url: '', publicId: '' };
}

async function seed() {
  console.log('Seeding database...');
  const admin = await User.findOne({ email: env.admin.email });
  if (!admin) {
    await User.create({
      name: env.admin.name,
      email: env.admin.email,
      passwordHash: await bcrypt.hash(env.admin.password, 10),
      role: 'superadmin',
    });
    console.log('Seeded admin account');
  }

  let setting = await Setting.findOne({ key: 'store' });
  if (!setting) {
    setting = await Setting.create({
      key: 'store',
      websiteName: 'SRK Vibes',
      logoName: 'SRK Vibes',
      whatsapp: '919876543210',
      email: 'hello@srkvibes.com',
      phone: '+91 98765 43210',
      address: 'Hyderabad, India',
      showPrices: true,
    });
  }

  if (isConfigured()) {
    try {
      await cloudinary.api.create_folder('srkvibes');
      await cloudinary.api.create_folder('srkvibes/categories');
      await cloudinary.api.create_folder('srkvibes/products');
      await cloudinary.api.create_folder('srkvibes/payments');
      await cloudinary.api.create_folder('srkvibes/settings');
    } catch (error) {
      console.warn('Cloudinary folder setup:', error.message);
    }
  }

  if (!setting.heroImage && isConfigured()) {
    const hero = await uploadRemote('https://images.unsplash.com/photo-1549465220-1a8b9238cd48?auto=format&fit=crop&w=1400&q=80', 'srkvibes/settings', 'srk-hero');
    setting.heroImage = hero.url;
    setting.aboutImage = hero.url;
    setting.loginImage = hero.url;
    await setting.save();
  }

  if ((await Faq.countDocuments()) === 0) await Faq.insertMany(FAQS);

  if ((await Collection.countDocuments()) === 0) {
    const collections = [
      { slug: 'anniversary', title: 'Anniversary Collection', query: 'Anniversary', source: 'https://images.unsplash.com/photo-1518199266791-5375a83190b7?auto=format&fit=crop&w=1200&q=80' },
      { slug: 'birthday', title: 'Birthday Collection', query: 'Birthday', source: 'https://images.unsplash.com/photo-1464349095431-e9a21285b5f3?auto=format&fit=crop&w=1200&q=80' },
      { slug: 'festival', title: 'Festival Collection', query: 'Festival', source: 'https://images.unsplash.com/photo-1605810230434-7631ac76ec81?auto=format&fit=crop&w=1200&q=80' },
    ];
    for (const item of collections) {
      const uploaded = await uploadRemote(item.source, 'srkvibes/settings', item.slug);
      await Collection.create({ slug: item.slug, title: item.title, query: item.query, image: uploaded.url });
    }
  }

  if ((await Category.countDocuments()) === 0) {
    for (const item of CATEGORIES) {
      const uploaded = await uploadRemote(item.source, 'srkvibes/categories', item.slug);
      await Category.create({
        slug: item.slug,
        name: item.name,
        sizeLabel: item.sizeLabel,
        sizes: item.sizes,
        colors: item.colors,
        image: uploaded.url,
        imagePublicId: uploaded.publicId,
      });
    }
    console.log('Seeded categories');
  }

  if ((await Product.countDocuments()) === 0) {
    for (const item of PRODUCTS) {
      const uploaded = await uploadRemote(item.source, 'srkvibes/products', item.slug);
      await Product.create({
        slug: item.slug,
        name: item.name,
        category: item.category,
        branch: 'srkvibes',
        description: item.description,
        rating: item.rating,
        reviews: item.reviews,
        image: uploaded.url,
        imagePublicId: uploaded.publicId,
        gallery: uploaded.url ? [uploaded.url] : [],
        variants: item.variants,
      });
    }
    console.log('Seeded products');
  }

  await Counter.findOneAndUpdate({ key: 'barcode' }, { $max: { value: barcodeSeq } }, { upsert: true });
  const orderCount = await Counter.findOne({ key: 'order' });
  if (!orderCount) await Counter.create({ key: 'order', value: 1000 });
  const billCount = await Counter.findOne({ key: 'bill' });
  if (!billCount) await Counter.create({ key: 'bill', value: 0 });
  await ensureBranches();
}

module.exports = seed;

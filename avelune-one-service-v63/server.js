const express = require('express');
const cors = require('cors');
const multer = require('multer');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 4000;
const DATA_DIR = path.join(__dirname, 'data');
const UPLOAD_DIR = path.join(__dirname, 'uploads');
const PUBLIC_DIR = path.join(__dirname, 'public');

if (!fs.existsSync(UPLOAD_DIR)) fs.mkdirSync(UPLOAD_DIR, { recursive: true });

app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use('/uploads', express.static(UPLOAD_DIR));
app.use(express.static(PUBLIC_DIR));

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname);
    const safe = file.originalname.replace(/\.[^/.]+$/, '').replace(/[^a-zA-Z0-9-_]/g, '-');
    cb(null, `${Date.now()}-${safe}${ext}`);
  }
});
const upload = multer({ storage });

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(DATA_DIR, name), 'utf-8'));
}
function writeJson(name, data) {
  fs.writeFileSync(path.join(DATA_DIR, name), JSON.stringify(data, null, 2), 'utf-8');
}
function baseUrl(req) {
  return `${req.protocol}://${req.get('host')}`;
}
function normalizeAssetUrl(url) {
  if (!url) return '';
  const str = String(url).trim();
  const match = str.match(/\/uploads\/[^\s"'?#]+/);
  if (match) return match[0];
  return str;
}
function cartesian(arrays) {
  return arrays.reduce((acc, current) => acc.flatMap(a => current.map(v => a.concat([v]))), [[]]);
}
function buildVariants(product) {
  const options = Array.isArray(product.options) ? product.options.filter(o => o.name && Array.isArray(o.values) && o.values.length) : [];
  if (!options.length) return [];
  const names = options.map(o => o.name);
  const combos = cartesian(options.map(o => o.values));
  return combos.map((combo, index) => {
    const optionValues = {};
    combo.forEach((value, i) => optionValues[names[i]] = value);
    const suffix = combo.map(v => String(v).toUpperCase().replace(/\s+/g, '').slice(0, 6)).join('-');
    return {
      id: index + 1,
      sku: `${product.sku}-${suffix}`,
      price: Number(product.price || 0),
      inventory: Number(product.inventory || 0),
      optionValues
    };
  });
}

function normalizeOptionValues(values) {
  if (Array.isArray(values)) {
    const joined = values.map(v => String(v ?? '')).join(',');
    return joined
      .split(/[，,\n\r\/;|]+/)
      .map(v => v.trim())
      .filter(Boolean);
  }
  return String(values || '')
    .split(/[，,\n\r\/;|]+/)
    .map(v => v.trim())
    .filter(Boolean);
}

function normalizeOptions(options) {
  if (!Array.isArray(options)) return [];
  return options
    .map(opt => ({
      name: String(opt?.name || '').trim(),
      values: normalizeOptionValues(opt?.values || [])
    }))
    .filter(opt => opt.name && opt.values.length);
}


function hydrateProductForRead(product) {
  const options = normalizeOptions(product.options || []);
  const next = { ...product, options };
  next.variants = buildVariants({ ...next, options });
  return next;
}

function hydrateProductsForRead(products) {
  return Array.isArray(products) ? products.map(hydrateProductForRead) : [];
}

function migrateProductsFile() {
  const file = path.join(DATA_DIR, 'products.json');
  if (!fs.existsSync(file)) return;
  try {
    const products = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const migrated = hydrateProductsForRead(products);
    fs.writeFileSync(file, JSON.stringify(migrated, null, 2), 'utf-8');
  } catch (e) {}
}

function normalizeProduct(body) {
  const templateId = body.templateId || 'generic';
  const imageSlots = body.imageSlots || {};
  const slotKeys = Object.keys(imageSlots);
  const normalizedSlots = Object.fromEntries(slotKeys.map(k => [k, normalizeAssetUrl(imageSlots[k])]).filter(([,v]) => !!v));
  const images = Object.keys(normalizedSlots).map(k => normalizedSlots[k]).filter(Boolean);
  const coverImage = images[0] || '';
  const gallery = images.slice(1);
  const payload = {
    templateId,
    name: body.name || '',
    categoryId: Number(body.categoryId || 0),
    price: Number(body.price || 0),
    comparePrice: Number(body.comparePrice || 0),
    inventory: Number(body.inventory || 0),
    status: body.status || 'draft',
    sku: body.sku || '',
    rating: Number(body.rating || 4.8),
    reviews: Number(body.reviews || 0),
    shortDescription: body.shortDescription || '',
    longDescription: body.longDescription || '',
    features: Array.isArray(body.features) ? body.features : [],
    coverImage,
    gallery,
    imageSlots: normalizedSlots,
    options: normalizeOptions(body.options),
    customFields: body.customFields || {},
    featured: !!body.featured,
    slug: body.slug || String(body.name || '').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')
  };
  payload.variants = buildVariants(payload);
  return payload;
}

migrateProductsFile();

app.get('/health', (_req, res) => res.json({ ok: true, message: 'Avelune v8 is running' }));
app.get('/api/templates', (_req, res) => res.json(readJson('templates.json')));
app.get('/api/markets', (_req, res) => res.json(readJson('markets.json')));
app.put('/api/markets', (req, res) => {
  const markets = Array.isArray(req.body) ? req.body : [];
  writeJson('markets.json', markets);
  res.json(markets);
});
app.get('/api/reviews', (_req, res) => res.json(readJson('reviews.json')));
app.post('/api/reviews', (req, res) => {
  const reviews = readJson('reviews.json');
  const nextId = reviews.length ? Math.max(...reviews.map(r => Number(r.id || 0))) + 1 : 1;
  const payload = {
    id: nextId,
    name: req.body.name || '',
    rating: Number(req.body.rating || 5),
    title: req.body.title || '',
    body: req.body.body || '',
    location: req.body.location || '',
    productSlug: req.body.productSlug || ''
  };
  reviews.unshift(payload);
  writeJson('reviews.json', reviews);
  res.json(payload);
});
app.put('/api/reviews/:id', (req, res) => {
  const reviews = readJson('reviews.json');
  const index = reviews.findIndex(r => String(r.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ message: 'Review not found' });
  reviews[index] = { ...reviews[index], ...req.body, id: reviews[index].id, rating: Number(req.body.rating ?? reviews[index].rating) };
  writeJson('reviews.json', reviews);
  res.json(reviews[index]);
});
app.delete('/api/reviews/:id', (req, res) => {
  let reviews = readJson('reviews.json');
  reviews = reviews.filter(r => String(r.id) !== String(req.params.id));
  writeJson('reviews.json', reviews);
  res.json({ ok: true });
});

app.get('/api/categories', (_req, res) => res.json(readJson('categories.json')));
app.post('/api/categories', (req, res) => {
  const categories = readJson('categories.json');
  const nextId = categories.length ? Math.max(...categories.map(c => c.id)) + 1 : 1;
  const payload = { id: nextId, nameEn: req.body.nameEn || '', nameZh: req.body.nameZh || '', slug: req.body.slug || `category-${nextId}`, active: req.body.active !== false };
  categories.push(payload);
  writeJson('categories.json', categories);
  res.json(payload);
});
app.put('/api/categories/:id', (req, res) => {
  const categories = readJson('categories.json');
  const index = categories.findIndex(c => String(c.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ message: 'Category not found' });
  categories[index] = { ...categories[index], ...req.body, id: categories[index].id };
  writeJson('categories.json', categories);
  res.json(categories[index]);
});
app.delete('/api/categories/:id', (req, res) => {
  const id = String(req.params.id);
  const products = readJson('products.json');
  if (products.some(p => String(p.categoryId) === id)) {
    return res.status(400).json({ message: 'Please move products out of this category first.' });
  }
  let categories = readJson('categories.json');
  categories = categories.filter(c => String(c.id) !== id);
  writeJson('categories.json', categories);
  res.json({ ok: true });
});

app.get('/api/products', (req, res) => {
  let products = hydrateProductsForRead(readJson('products.json'));
  const status = req.query.status;
  const q = (req.query.q || '').toLowerCase();
  if (status) products = products.filter(p => p.status === status);
  if (q) products = products.filter(p => `${p.name} ${p.shortDescription} ${p.sku}`.toLowerCase().includes(q));
  res.json(products);
});
app.get('/api/products/slug/:slug', (req, res) => {
  const products = hydrateProductsForRead(readJson('products.json'));
  const product = products.find(p => String(p.slug) === String(req.params.slug));
  if (!product) return res.status(404).json({ message: 'Product not found' });
  res.json(product);
});
app.get('/api/products/:id', (req, res) => {
  const products = hydrateProductsForRead(readJson('products.json'));
  const product = products.find(p => String(p.id) === String(req.params.id));
  if (!product) return res.status(404).json({ message: 'Product not found' });
  res.json(product);
});
app.post('/api/products', (req, res) => {
  const products = readJson('products.json');
  const nextId = products.length ? Math.max(...products.map(p => p.id)) + 1 : 1;
  const payload = { id: nextId, ...normalizeProduct(req.body) };
  products.unshift(payload);
  writeJson('products.json', products);
  res.json(payload);
});
app.put('/api/products/:id', (req, res) => {
  const products = readJson('products.json');
  const index = products.findIndex(p => String(p.id) === String(req.params.id));
  if (index === -1) return res.status(404).json({ message: 'Product not found' });
  const existing = products[index];
  const normalized = normalizeProduct({ ...existing, ...req.body });
  products[index] = { ...existing, ...normalized, id: existing.id };
  writeJson('products.json', products);
  res.json(products[index]);
});
app.delete('/api/products/:id', (req, res) => {
  let products = readJson('products.json');
  products = products.filter(p => String(p.id) !== String(req.params.id));
  writeJson('products.json', products);
  res.json({ ok: true });
});
app.patch('/api/products/:id/status', (req, res) => {
  const products = readJson('products.json');
  const item = products.find(p => String(p.id) === String(req.params.id));
  if (!item) return res.status(404).json({ message: 'Product not found' });
  item.status = req.body.status || item.status;
  writeJson('products.json', products);
  res.json(item);
});

app.post('/api/upload', upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'No file uploaded' });
  res.json({ file: { filename: req.file.filename, originalname: req.file.originalname, url: `/uploads/${req.file.filename}` } });
});

app.get('/api/orders', (_req, res) => res.json(readJson('orders.json')));

app.get('/api/orders/lookup', (req, res) => {
  const orders = readJson('orders.json');
  const orderNo = String(req.query.orderNo || '').trim().toLowerCase();
  const email = String(req.query.email || '').trim().toLowerCase();
  const order = orders.find(o => String(o.orderNo || '').toLowerCase() === orderNo && String(o.email || '').toLowerCase() === email);
  if (!order) return res.status(404).json({ message: 'Order not found' });
  res.json(order);
});

app.post('/api/orders', (req, res) => {
  const orders = readJson('orders.json');
  const nextId = orders.length ? Math.max(...orders.map(o => o.id)) + 1 : 1;
  const now = new Date();
  const orderNo = `AV-${String(now.getTime()).slice(-6)}`;
  const subtotal = Number(req.body.subtotal || 0);
  const shippingFee = Number(req.body.shippingFee || 0);
  const taxAmount = Number(req.body.taxAmount || 0);
  const order = {
    id: nextId,
    orderNo,
    firstName: req.body.firstName || 'Guest',
    lastName: req.body.lastName || '',
    customerName: [req.body.firstName || 'Guest', req.body.lastName || ''].filter(Boolean).join(' '),
    email: req.body.email || '',
    phone: req.body.phone || '',
    company: req.body.company || '',
    country: req.body.country || '',
    marketCode: req.body.marketCode || '',
    languageCode: req.body.languageCode || '',
    currency: req.body.currency || 'EUR',
    state: req.body.state || '',
    city: req.body.city || '',
    zipCode: req.body.zipCode || '',
    addressLine1: req.body.addressLine1 || '',
    addressLine2: req.body.addressLine2 || '',
    notes: req.body.notes || '',
    items: Array.isArray(req.body.items) ? req.body.items : [],
    subtotal,
    shippingFee,
    taxAmount,
    totalAmount: subtotal + shippingFee + taxAmount,
    paymentStatus: req.body.paymentStatus || '待支付',
    fulfillmentStatus: req.body.fulfillmentStatus || '等待支付',
    paymentProvider: req.body.paymentProvider || 'demo',
    paymentSessionId: req.body.paymentSessionId || '',
    paymentIntentId: req.body.paymentIntentId || '',
    createdAt: `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')} ${String(now.getHours()).padStart(2,'0')}:${String(now.getMinutes()).padStart(2,'0')}`
  };
  orders.unshift(order);
  writeJson('orders.json', orders);
  res.json(order);
});
app.patch('/api/orders/:id/status', (req, res) => {
  const orders = readJson('orders.json');
  const order = orders.find(o => String(o.id) === String(req.params.id));
  if (!order) return res.status(404).json({ message: 'Order not found' });
  if (req.body.paymentStatus) order.paymentStatus = req.body.paymentStatus;
  if (req.body.fulfillmentStatus) order.fulfillmentStatus = req.body.fulfillmentStatus;
  if (typeof req.body.trackingNumber === 'string') order.trackingNumber = req.body.trackingNumber;
  if (typeof req.body.statusNote === 'string') order.statusNote = req.body.statusNote;
  if (typeof req.body.carrier === 'string') order.carrier = req.body.carrier;
  writeJson('orders.json', orders);
  res.json(order);
});

app.get('/api/settings', (_req, res) => res.json(readJson('settings.json')));
app.put('/api/settings', (req, res) => {
  const current = readJson('settings.json');
  const updated = { ...current, ...req.body };
  writeJson('settings.json', updated);
  res.json(updated);
});
app.get('/api/homepage', (_req, res) => res.json(readJson('homepage.json')));
app.put('/api/homepage', (req, res) => {
  const current = readJson('homepage.json');
  const updated = { ...current, ...req.body };
  writeJson('homepage.json', updated);
  res.json(updated);
});

const staticPages = {
  '/': 'index.html',
  '/admin': 'admin/index.html',
  '/checkout': 'checkout.html',
  '/checkout-success': 'checkout-success.html',
  '/contact': 'contact.html',
  '/privacy-policy': 'privacy-policy.html',
  '/refund-policy': 'refund-policy.html',
  '/shipping-policy': 'shipping-policy.html',
  '/terms-of-service': 'terms-of-service.html',
  '/faq': 'faq.html',
  '/order-lookup': 'order-lookup.html'
};
app.get('/products/:slug', (_req, res) => res.sendFile(path.join(PUBLIC_DIR, 'product.html')));
Object.entries(staticPages).forEach(([route, file]) => {
  app.get(route, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file)));
});

app.listen(PORT, () => {
  console.log(`Avelune v8 running on http://localhost:${PORT}`);
  console.log(`Storefront: http://localhost:${PORT}`);
  console.log(`Admin: http://localhost:${PORT}/admin`);
});

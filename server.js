const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ADMIN_PASS = process.env.ADMIN_PASS || '736712';
const dataFile = path.join(__dirname, 'data.json');
const activityFile = path.join(__dirname, 'activity.json');
const uploadDir = path.join(__dirname, 'public', 'uploads');

const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME || '';
const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY || '';
const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET || '';

const SUPPORTED_CITIES = [
  'Taizz',
  'Sanaa',
  'Aden',
  'Ibb',
  'Hodeidah',
  'Mukalla',
  'Dhamar',
  'Marib',
  'Mocha',
  'Al-Turbah',
  'Amran',
  'Al-Mahwit',
  'Al-Bayda',
  'Shabwah',
  'Lahij',
  'Abyan',
  'Hajjah',
  'Saada',
  'Al-Jawf',
  'Al-Mahrah',
  'Socotra',
  'Raymah'
];

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
if (!fs.existsSync(dataFile)) {
  fs.writeFileSync(dataFile, '[]');
}
if (!fs.existsSync(activityFile)) {
  fs.writeFileSync(activityFile, '[]');
}

function hasCloudinaryConfig() {
  return Boolean(CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET);
}

function optimizeCloudinaryUrl(url) {
  if (!url || !url.includes('res.cloudinary.com') || !url.includes('/image/upload/')) {
    return url;
  }
  if (url.includes('/image/upload/f_auto,q_auto/')) {
    return url;
  }
  return url.replace('/image/upload/', '/image/upload/f_auto,q_auto/');
}

function extractCloudinaryPublicId(url) {
  if (!url || !url.includes('res.cloudinary.com')) return null;
  try {
    const u = new URL(url);
    const uploadMarker = '/image/upload/';
    const idx = u.pathname.indexOf(uploadMarker);
    if (idx === -1) return null;
    let rest = u.pathname.slice(idx + uploadMarker.length);
    rest = rest.replace(/^f_auto,q_auto\//, '');
    rest = rest.replace(/^v\d+\//, '');
    return rest.replace(/\.[a-zA-Z0-9]+$/, '');
  } catch {
    return null;
  }
}

function cloudinaryRequest(apiPath, fields) {
  return new Promise((resolve, reject) => {
    if (!hasCloudinaryConfig()) {
      return reject(new Error('Cloudinary configuration is incomplete'));
    }

    const timestamp = Math.floor(Date.now() / 1000);
    const signParams = { ...fields, timestamp };
    const signatureBase = Object.keys(signParams)
      .filter(k => signParams[k] !== undefined && signParams[k] !== null && signParams[k] !== '')
      .sort()
      .map(k => `${k}=${signParams[k]}`)
      .join('&');

    const signature = crypto
      .createHash('sha1')
      .update(`${signatureBase}${CLOUDINARY_API_SECRET}`)
      .digest('hex');

    const payload = JSON.stringify({
      ...fields,
      api_key: CLOUDINARY_API_KEY,
      timestamp,
      signature
    });

    const options = {
      hostname: 'api.cloudinary.com',
      path: `/v1_1/${CLOUDINARY_CLOUD_NAME}${apiPath}`,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload)
      }
    };

    const req = https.request(options, res => {
      let raw = '';
      res.on('data', chunk => { raw += chunk; });
      res.on('end', () => {
        try {
          const parsed = JSON.parse(raw);
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            reject(new Error(parsed.error?.message || 'Cloudinary request failed'));
          }
        } catch {
          reject(new Error('Invalid Cloudinary response'));
        }
      });
    });

    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function uploadSingleImage(imageInput) {
  if (!imageInput || typeof imageInput !== 'string') return '';

  if (imageInput.startsWith('data:image/')) {
    if (hasCloudinaryConfig()) {
      const result = await cloudinaryRequest('/image/upload', {
        file: imageInput,
        folder: 'dallal-platform'
      });
      return optimizeCloudinaryUrl(result.secure_url || '');
    }

    const matches = imageInput.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
    if (matches) {
      const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
      const fileName = `${Date.now()}-${Math.round(Math.random() * 1e6)}.${ext}`;
      fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(matches[2], 'base64'));
      return `/uploads/${fileName}`;
    }
  return optimizeCloudinaryUrl(imageInput);
}

async function deleteImageIfNeeded(imageUrl) {
  if (!imageUrl) return;
  if (imageUrl.startsWith('/uploads/')) {
    const imgPath = path.join(__dirname, 'public', imageUrl);
    if (fs.existsSync(imgPath)) {
      try { fs.unlinkSync(imgPath); } catch {}
    }
    return;
  }

  const publicId = extractCloudinaryPublicId(imageUrl);
  if (publicId && hasCloudinaryConfig()) {
    try {
      await cloudinaryRequest('/image/destroy', { public_id: publicId });
    } catch {}
  }
}

function getListings() {
  try {
    return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
  } catch {
    return [];
  }
}

function saveListings(items) {
  fs.writeFileSync(dataFile, JSON.stringify(items, null, 2));
}

function getActivity() {
  try {
    return JSON.parse(fs.readFileSync(activityFile, 'utf8'));
  } catch {
    return [];
  }
}

function getClientIp(req) {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.socket?.remoteAddress || 'unknown';
}

function recordActivity(type, message, extra = {}) {
  try {
    const logs = getActivity();
    logs.push({
      id: `${Date.now()}-${Math.round(Math.random() * 1e5)}`,
      type,
      message,
      timestamp: new Date().toISOString(),
      ...extra
    });
    const trimmed = logs.slice(-500);
    fs.writeFileSync(activityFile, JSON.stringify(trimmed, null, 2));
  } catch {}
}

function isAuthorized(req) {
  return req.headers['x-admin-pass'] === ADMIN_PASS;
}

const mimeTypes = {
  '.html': 'text/html',
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif'
};

const server = http.createServer((req, res) => {
  const urlObj = new URL(req.url, 'http://localhost:3000');

  if (urlObj.pathname === '/api/meta' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      cities: SUPPORTED_CITIES,
      cloudinaryEnabled: hasCloudinaryConfig()
    }));
    return;
  }

  if (urlObj.pathname === '/api/track' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end',async () => {
      try {
        const payload = body ? JSON.parse(body) : {};
        const page = String(payload.page || '/').slice(0, 120);
        const action = String(payload.action || 'visit').slice(0, 80);
        const detail = String(payload.detail || '').slice(0, 200);
        const ua = String(req.headers['user-agent'] || '').slice(0, 180);
        const ip = getClientIp(req);

        recordActivity(
          action === 'buy_click' ? 'buy_click' : 'visit',
          detail || `Visited page: ${page}`,
          { page, action, ip, userAgent: ua }
        );

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ ok: true }));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid tracking request' }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/activity' && req.method === 'GET') {
    if (!isAuthorized(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Admin authorization required' }));
      return;
    }

    const typeFilter = urlObj.searchParams.get('type') || 'All';
    let logs = getActivity().slice().reverse();
    if (typeFilter !== 'All' && typeFilter !== 'الكل') {
      logs = logs.filter(entry => entry.type === typeFilter);
    }

    const totalVisits = getActivity().filter(e => e.type === 'visit').length;
    const totalSales = getActivity().filter(e => e.type === 'listing_sold').length;
    const totalBuyClicks = getActivity().filter(e => e.type === 'buy_click').length;

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      summary: {
        totalVisits,
        totalBuyClicks,
        totalSales,
        totalLogs: getActivity().length
      },
      logs: logs.slice(0, 150)
    }));
    return;
  }

  if (urlObj.pathname === '/api/admin/login' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { password } = JSON.parse(body);
        if (password === ADMIN_PASS) {
          recordActivity('admin_login', 'Admin logged in successfully', {
            ip: getClientIp(req),
            userAgent: String(req.headers['user-agent'] || '').slice(0, 180)
          });
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
        } else {
          recordActivity('failed_login', 'Failed admin login attempt', {
            ip: getClientIp(req),
            userAgent: String(req.headers['user-agent'] || '').slice(0, 180)
          });
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Invalid password' }));
        }
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'Invalid request' }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/stats' && req.method === 'GET') {
    const items = getListings();
    const activeCount = items.filter(i => i.status !== 'sold').length;
    const soldCount = items.filter(i => i.status === 'sold').length;
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({
      total: items.length,
      active: activeCount,
      sold: soldCount,
      cloudinaryEnabled: hasCloudinaryConfig()
    }));
    return;
  }

  if (urlObj.pathname === '/api/listings' && req.method === 'GET') {
    let items = getListings();
    const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
    const category = urlObj.searchParams.get('category') || 'الكل';
    const city = urlObj.searchParams.get('city') || 'الكل';
    const area = (urlObj.searchParams.get('area') || '').trim().toLowerCase();
    const sort = urlObj.searchParams.get('sort') || 'newest';

    if (search) {
      items = items.filter(i =>
        (i.title && i.title.toLowerCase().includes(search)) ||
        (i.description && i.description.toLowerCase().includes(search)) ||
        (i.area_detail && i.area_detail.toLowerCase().includes(search)) ||
        (i.city && i.city.toLowerCase().includes(search))
      );
    }
    if (category !== 'الكل' && category !== 'All') {
      items = items.filter(i => i.category === category);
    }
    if (city !== 'الكل' && city !== 'All') {
      items = items.filter(i => i.city === city);
    }
    if (area) {
      items = items.filter(i =>
        (i.area_detail && i.area_detail.toLowerCase().includes(area)) ||
        (i.district && i.district.toLowerCase().includes(area))
      );
    }

    if (sort === 'price_asc') {
      items.sort((a, b) => (Number(a.price) || 0) - (Number(b.price) || 0));
    } else if (sort === 'price_desc') {
      items.sort((a, b) => (Number(b.price) || 0) - (Number(a.price) || 0));
    } else {
      items.sort((a, b) => b.id - a.id);
    }

    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(items));
    return;
  }

  if (urlObj.pathname === '/api/listings' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body);
        const uploadedUrls = [];

        if (Array.isArray(data.imagesBase64) && data.imagesBase64.length > 0) {
          for (const img of data.imagesBase64.slice(0, 5)) {
            const url = await uploadSingleImage(img);
            if (url) uploadedUrls.push(url);
          }
        } else if (data.imageBase64) {
          const url = await uploadSingleImage(data.imageBase64);
          if (url) uploadedUrls.push(url);
        }

        const areaDetail = String(data.area_detail || data.district || data.location_detail || '').trim();
        const city = String(data.city || 'Taizz').trim();

        const items = getListings();
        const newItem = {
          id: Date.now(),
          title: data.title || '',
          category: data.category || 'متنوعة',
          price: Number(data.price) || 0,
          currency: data.currency || 'ريال يمني',
          city,
          area_detail: areaDetail,
          district: areaDetail,
          condition: data.condition || 'مستعمل',
          phone: data.phone || '',
          description: data.description || '',
          image_url: uploadedUrls[0] || '',
          images: uploadedUrls,
          created_at: new Date().toISOString(),
          status: 'active'
        };
        items.push(newItem);
        saveListings(items);

        recordActivity(
          'listing_created',
          `New listing created: "${newItem.title}" in ${newItem.city}${newItem.area_detail ? ` - ${newItem.area_detail}` : ''}`,
          {
            listingId: newItem.id,
            city: newItem.city,
            area_detail: newItem.area_detail,
            price: newItem.price,
            phone: newItem.phone,
            ip: getClientIp(req)
          }
        );

        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(newItem));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || 'Invalid listing data' }));
      }
    });
    return;
  }

  if (urlObj.pathname.startsWith('/api/listings/') && req.method === 'PUT') {
    if (!isAuthorized(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Admin authorization required' }));
      return;
    }
    const id = Number(urlObj.pathname.split('/')[3]);
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const data = JSON.parse(body);
        const items = getListings();
        const idx = items.findIndex(i => i.id === id);
        if (idx === -1) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'Listing not found' }));
          return;
        }

        let newImageUrl = items[idx].image_url;
        let newImages = Array.isArray(items[idx].images) ? [...items[idx].images] : (newImageUrl ? [newImageUrl] : []);

        if (data.imageBase64) {
          const uploaded = await uploadSingleImage(data.imageBase64);
          if (uploaded) {
            await deleteImageIfNeeded(items[idx].image_url);
            newImageUrl = uploaded;
            newImages = [uploaded];
          }
        }

        const updatedArea = data.area_detail !== undefined
          ? String(data.area_detail).trim()
          : (data.district !== undefined ? String(data.district).trim() : (items[idx].area_detail || ''));

        items[idx] = {
          ...items[idx],
          title: data.title ?? items[idx].title,
          category: data.category ?? items[idx].category,
          price: data.price !== undefined ? Number(data.price) : items[idx].price,
          currency: data.currency ?? items[idx].currency,
          city: data.city ?? items[idx].city,
          area_detail: updatedArea,
          district: updatedArea,
          condition: data.condition ?? items[idx].condition,
          phone: data.phone ?? items[idx].phone,
          description: data.description ?? items[idx].description,
          image_url: newImageUrl,
          images: newImages,
          status: data.status ?? items[idx].status
        };
        saveListings(items);

        recordActivity('listing_updated', `Updated listing ${id}: "${items[idx].title}"`, {
          listingId: id,
          ip: getClientIp(req)
        });

        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(items[idx]));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: err.message || 'Invalid listing data' }));
      }
    });
    return;
  }

  if (urlObj.pathname.startsWith('/api/listings/') && urlObj.pathname.endsWith('/sold') && req.method === 'PATCH') {
    const id = Number(urlObj.pathname.split('/')[3]);
    const items = getListings();
    const item = items.find(i => i.id === id);
    if (item) {
      item.status = 'sold';
      saveListings(items);
      recordActivity('listing_sold', `Listing marked sold/purchased: "${item.title}"`, {
        listingId: id,
        price: item.price,
        currency: item.currency,
        city: item.city,
        area_detail: item.area_detail || '',
        ip: getClientIp(req)
      });
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (urlObj.pathname.startsWith('/api/listings/') && req.method === 'DELETE') {
    if (!isAuthorized(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'Admin authorization required' }));
      return;
    }
    const id = Number(urlObj.pathname.split('/')[3]);
    let items = getListings();
    const target = items.find(i => i.id === id);
    if (target) {
      const allImgs = Array.isArray(target.images) && target.images.length > 0
        ? target.images
        : (target.image_url ? [target.image_url] : []);
      for (const img of allImgs) {
        await deleteImageIfNeeded(img);
      }
      recordActivity('listing_deleted', `Deleted listing: "${target.title}"`, {
        listingId: id,
        ip: getClientIp(req)
      });
    }
    items = items.filter(i => i.id !== id);
    saveListings(items);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  const cleanUrl = urlObj.pathname === '/' ? 'index.html' : urlObj.pathname.replace(/^\/+/, '');
  const filePath = path.join(__dirname, 'public', cleanUrl);
  fs.readFile(filePath, (err, content) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Page not found');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const type = mimeTypes[ext] || 'application/octet-stream';
    const extra = type.startsWith('text/') || type === 'application/javascript' || type === 'application/json' ? '; charset=utf-8' : '';
    res.writeHead(200, { 'Content-Type': `${type}${extra}` });
    res.end(content);
  });
});

server.listen(3000, '0.0.0.0', () => {
  console.log('Server running at http://localhost:3000');
});


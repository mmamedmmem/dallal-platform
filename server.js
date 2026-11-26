const http = require('http');
const fs = require('fs');
const path = require('path');

const ADMIN_PASS = '736712';
const dataFile = path.join(__dirname, 'data.json');
const uploadDir = path.join(__dirname, 'public', 'uploads');

if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}
if (!fs.existsSync(dataFile)) {
  fs.writeFileSync(dataFile, '[]');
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

  if (urlObj.pathname === '/api/admin/login' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { password } = JSON.parse(body);
        if (password === ADMIN_PASS) {
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ ok: true }));
        } else {
          res.writeHead(401, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'كلمة المرور غير صحيحة' }));
        }
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'طلب غير صالح' }));
      }
    });
    return;
  }

  if (urlObj.pathname === '/api/listings' && req.method === 'GET') {
    let items = getListings();
    const search = (urlObj.searchParams.get('search') || '').trim().toLowerCase();
    const category = urlObj.searchParams.get('category') || 'الكل';
    const city = urlObj.searchParams.get('city') || 'الكل';

    if (search) {
      items = items.filter(i =>
        (i.title && i.title.toLowerCase().includes(search)) ||
        (i.description && i.description.toLowerCase().includes(search))
      );
    }
    if (category !== 'الكل') {
      items = items.filter(i => i.category === category);
    }
    if (city !== 'الكل') {
      items = items.filter(i => i.city === city);
    }

    items.sort((a, b) => b.id - a.id);
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(items));
    return;
  }

  if (urlObj.pathname === '/api/listings' && req.method === 'POST') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        let imageUrl = '';
        if (data.imageBase64 && data.imageBase64.startsWith('data:image/')) {
          const matches = data.imageBase64.match(/^data:image\/([a-zA-Z0-9]+);base64,(.+)$/);
          if (matches) {
            const ext = matches[1] === 'jpeg' ? 'jpg' : matches[1];
            const fileName = `${Date.now()}-${Math.round(Math.random() * 1e6)}.${ext}`;
            fs.writeFileSync(path.join(uploadDir, fileName), Buffer.from(matches[2], 'base64'));
            imageUrl = `/uploads/${fileName}`;
          }
        }

        const items = getListings();
        const newItem = {
          id: Date.now(),
          title: data.title || '',
          category: data.category || 'متنوعة',
          price: Number(data.price) || 0,
          currency: data.currency || 'ريال يمني',
          city: data.city || 'تعز',
          condition: data.condition || 'مستعمل',
          phone: data.phone || '',
          description: data.description || '',
          image_url: imageUrl,
          status: 'active'
        };
        items.push(newItem);
        saveListings(items);
        res.writeHead(201, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(newItem));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'بيانات غير صالحة' }));
      }
    });
    return;
  }

  if (urlObj.pathname.startsWith('/api/listings/') && req.method === 'PUT') {
    if (!isAuthorized(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'صلاحية المتحكم مطلوبة' }));
      return;
    }
    const id = Number(urlObj.pathname.split('/')[3]);
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const data = JSON.parse(body);
        const items = getListings();
        const idx = items.findIndex(i => i.id === id);
        if (idx === -1) {
          res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(JSON.stringify({ error: 'الإعلان غير موجود' }));
          return;
        }
        items[idx] = {
          ...items[idx],
          title: data.title ?? items[idx].title,
          category: data.category ?? items[idx].category,
          price: data.price !== undefined ? Number(data.price) : items[idx].price,
          currency: data.currency ?? items[idx].currency,
          city: data.city ?? items[idx].city,
          condition: data.condition ?? items[idx].condition,
          phone: data.phone ?? items[idx].phone,
          description: data.description ?? items[idx].description,
          status: data.status ?? items[idx].status
        };
        saveListings(items);
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(items[idx]));
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: 'بيانات غير صالحة' }));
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
    }
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: true }));
    return;
  }

  if (urlObj.pathname.startsWith('/api/listings/') && req.method === 'DELETE') {
    if (!isAuthorized(req)) {
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ error: 'صلاحية المتحكم مطلوبة' }));
      return;
    }
    const id = Number(urlObj.pathname.split('/')[3]);
    let items = getListings();
    const target = items.find(i => i.id === id);
    if (target && target.image_url) {
      const imgPath = path.join(__dirname, 'public', target.image_url);
      if (fs.existsSync(imgPath)) {
        try { fs.unlinkSync(imgPath); } catch {}
      }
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
      res.end('الصفحة غير موجودة');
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


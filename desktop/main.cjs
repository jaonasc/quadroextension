'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { readArchive } = require('./archive-import.cjs');

const IMAGE_TYPES = new Map([['.png','image/png'], ['.jpg','image/jpeg'], ['.jpeg','image/jpeg'], ['.webp','image/webp'], ['.gif','image/gif'], ['.bmp','image/bmp']]);
const MAX_IMAGE_BYTES = 128 * 1024 * 1024;
const MAX_METADATA_BYTES = 16 * 1024 * 1024;
const MAX_LIBRARY_IMAGES = 10000;
const CSP = "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' data: https: http:; worker-src 'self' blob:; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'";

function resolveAsset(requestURL, root = __dirname) {
  const url = new URL(requestURL);
  if (url.protocol !== 'quadro:' || url.hostname !== 'app' || url.username || url.password || url.port) throw new Error('Endereço interno inválido.');
  const pathname = decodeURIComponent(url.pathname);
  if (pathname.includes('\0') || pathname.includes('\\')) throw new Error('Caminho interno inválido.');
  const segments = pathname.split('/').filter(Boolean);
  if (!['app', 'engine'].includes(segments[0])) throw new Error('Recurso interno inexistente.');
  const base = path.resolve(root, segments.shift());
  const target = path.resolve(base, ...segments);
  const relative = path.relative(base, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Caminho interno inválido.');
  return target;
}

function validateEndpoint(value) {
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Use um endereço HTTP ou HTTPS sem credenciais na URL.');
  return url.href;
}

function imageMime(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10]))) return 'image/png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg';
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif';
  if (bytes.toString('ascii', 0, 2) === 'BM') return 'image/bmp';
  throw new Error('O arquivo não contém uma imagem PNG, JPEG, WebP, GIF ou BMP válida.');
}

function parseOutput(dataURL) {
  if (typeof dataURL !== 'string') throw new Error('Imagem de saída inválida.');
  const match = /^data:(image\/(?:png|webp));base64,([A-Za-z0-9+/=\r\n]+)$/.exec(dataURL);
  if (!match || match[2].length > MAX_IMAGE_BYTES * 1.4) throw new Error('A saída deve ser uma imagem PNG ou WebP de até 128 MB.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || imageMime(bytes) !== match[1]) throw new Error('Conteúdo da imagem de saída inválido.');
  return { bytes, extension: match[1] === 'image/png' ? '.png' : '.webp' };
}

function usableTranslationBoxes(boxes) {
  return Array.isArray(boxes) && boxes.every(box => {
    if (!box || typeof box !== 'object' || Array.isArray(box) || typeof box.target !== 'string') return false;
    const geometry = box.geometry;
    if (!geometry || typeof geometry !== 'object' || Array.isArray(geometry)) return false;
    if (!box.target.trim()) return true;
    const x = geometry.X ?? geometry.x;
    const y = geometry.Y ?? geometry.y;
    const width = geometry.width ?? geometry.Width;
    const height = geometry.height ?? geometry.Height;
    return [x, y, width, height].every(Number.isFinite) && width > 0 && height > 0;
  });
}

async function fetchRemote(url, options = {}, binary = false, fetchImpl = fetch, endpointValidator = validateEndpoint) {
  try {
    const endpoint = endpointValidator(url);
    if (!options || typeof options !== 'object') throw new Error('Opções de conexão inválidas.');
    const method = String(options.method || 'GET').toUpperCase();
    if (!['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(method)) throw new Error('Método HTTP inválido.');
    const headers = new Headers(options.headers || {});
    for (const key of ['host', 'cookie', 'connection', 'content-length']) headers.delete(key);
    if (options.body != null && typeof options.body !== 'string') throw new Error('O corpo da requisição deve ser texto.');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 120000);
    try {
      // Redirects are followed manually so each destination is validated as well.
      let current = endpoint;
      let activeMethod = method;
      let body = ['GET','HEAD'].includes(method) ? undefined : options.body;
      for (let redirects = 0; redirects <= 5; redirects++) {
        const response = await fetchImpl(current, { method: activeMethod, headers, body, signal: controller.signal, redirect: 'manual', credentials: 'omit' });
        if ([301,302,303,307,308].includes(response.status) && response.headers.get('location')) {
          if (redirects === 5) throw new Error('A conexão excedeu o limite de redirecionamentos.');
          const next = endpointValidator(new URL(response.headers.get('location'), current).href);
          if (new URL(next).origin !== new URL(current).origin) headers.delete('authorization');
          current = next;
          if (response.status === 303 || ([301,302].includes(response.status) && activeMethod === 'POST')) { activeMethod = 'GET'; body = undefined; }
          await response.body?.cancel();
          continue;
        }
        if (binary) return { ok: response.ok, status: response.status, base64: Buffer.from(await response.arrayBuffer()).toString('base64'), error: response.ok ? null : `HTTP ${response.status}` };
        const raw = await response.text();
        let data = raw;
        try { data = JSON.parse(raw); } catch {}
        return { ok: response.ok, status: response.status, data, error: response.ok ? null : `HTTP ${response.status}` };
      }
    } finally { clearTimeout(timer); }
  } catch (error) {
    return { ok: false, status: 0, ...(binary ? { base64: null } : { data: null }), error: error.name === 'AbortError' ? 'A conexão excedeu 120 segundos.' : error.message };
  }
}

async function createModelCache(profile, fetchImpl = fetch) {
  const directory = path.join(profile, 'models');
  await fs.mkdir(directory, { recursive: true });
  const pending = new Map();
  return async function fetchModel(value) {
    try {
      const url = new URL(validateEndpoint(value));
      if (url.protocol !== 'https:' || url.hostname !== 'www.modelscope.cn' || !url.pathname.startsWith('/models/RapidAI/RapidOCR/resolve/') || !/\.(onnx|txt)$/.test(url.pathname)) throw new Error('Endereço de modelo OCR não permitido.');
      const key = crypto.createHash('sha256').update(url.href).digest('hex');
      const target = path.join(directory, key + '.bin');
      try {
        const cached = await fs.readFile(target);
        if (cached.length) return { ok: true, status: 200, base64: cached.toString('base64'), error: null, cached: true };
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (pending.has(key)) return pending.get(key);
      const task = (async () => {
        const result = await fetchRemote(url.href, {}, true, fetchImpl, next => {
          const safe = validateEndpoint(next);
          if (new URL(safe).protocol !== 'https:') throw new Error('O download de modelos exige HTTPS.');
          return safe;
        });
        if (result.ok && result.status === 200 && result.base64) {
          const temporary = target + '.' + crypto.randomUUID() + '.tmp';
          await fs.writeFile(temporary, Buffer.from(result.base64, 'base64'));
          await fs.rename(temporary, target);
        }
        return result;
      })();
      pending.set(key, task);
      try { return await task; } finally { pending.delete(key); }
    } catch (error) { return { ok: false, status: 0, base64: null, error: error.message }; }
  };
}

async function createStore(profile) {
  const originals = path.join(profile, 'imports');
  const outputs = path.join(profile, 'results');
  await Promise.all([fs.mkdir(originals, { recursive: true }), fs.mkdir(outputs, { recursive: true })]);
  const images = new Map();
  const translated = new Map();
  const catalogPath = path.join(profile, 'catalog.json');
  const contained = async target => {
    const relative = path.relative(await fs.realpath(profile), await fs.realpath(target));
    if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Arquivo fora do perfil local.');
  };
  let catalog;
  try { catalog = JSON.parse(await fs.readFile(catalogPath, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw new Error('Não foi possível ler o catálogo local.'); }
  if (catalog !== undefined && (!Array.isArray(catalog) || catalog.length > MAX_LIBRARY_IMAGES)) throw new Error('Catálogo local inválido.');
  for (const entry of catalog || []) {
    if (!entry || !/^[a-f0-9-]{36}$/.test(entry.id) || typeof entry.name !== 'string' || !entry.name || path.basename(entry.name) !== entry.name || !IMAGE_TYPES.has(entry.extension) || ![...IMAGE_TYPES.values()].includes(entry.mime)) continue;
    const source = path.join(originals, entry.id + entry.extension);
    try { await contained(source); if (!(await fs.stat(source)).isFile()) continue; } catch { continue; }
    const sortKey=typeof entry.sortKey==='string'&&entry.sortKey.length<=2048&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(entry.sortKey)?entry.sortKey:undefined;
    images.set(entry.id, { id: entry.id, name: entry.name, path: source, mime: entry.mime,sortKey });
    if (['.png','.webp'].includes(entry.translatedExtension)) {
      const output = path.join(outputs, entry.id + entry.translatedExtension);
      try { await contained(output); if ((await fs.stat(output)).isFile()) translated.set(entry.id, { path: output, mime: entry.translatedExtension === '.png' ? 'image/png' : 'image/webp' }); } catch {}
    }
  }
  let catalogQueue = Promise.resolve();
  function saveCatalog() {
    const serialized = JSON.stringify([...images.values()].map(entry => ({ id: entry.id, name: entry.name, extension: path.extname(entry.path), mime: entry.mime,sortKey:entry.sortKey, translatedExtension: translated.has(entry.id) ? path.extname(translated.get(entry.id).path) : undefined })));
    const next = catalogQueue.catch(() => {}).then(async () => {
      const temporary = catalogPath + '.' + crypto.randomUUID() + '.tmp';
      await fs.writeFile(temporary, serialized, { mode: 0o600 });
      await fs.rename(temporary, catalogPath);
    });
    catalogQueue = next;
    return next;
  }
  function getImage(id) {
    if (typeof id !== 'string' || !images.has(id)) throw new Error('Imagem não encontrada no catálogo local.');
    return images.get(id);
  }
  const displayName=value=>String(value).replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,480);
  async function addCopy(bytes,extension,name,sortKey){
    if(images.size>=MAX_LIBRARY_IMAGES)throw new Error('A biblioteca atingiu 10.000 páginas. Remova páginas antes de importar mais.');
    if(!IMAGE_TYPES.has(extension)||bytes.length>MAX_IMAGE_BYTES)throw new Error('Imagem inválida ou maior que 128 MB.');
    const mime=imageMime(bytes),id=crypto.randomUUID(),stored=path.join(originals,id+extension);
    await contained(originals);
    await fs.writeFile(stored,bytes,{flag:'wx'});
    const entry={id,name:displayName(name),path:stored,mime,sortKey};
    images.set(id,entry);
    try{await saveCatalog();}
    catch(error){images.delete(id);await fs.unlink(stored).catch(()=>{});throw error;}
    return {id,name:entry.name,...(sortKey?{sortKey}:{})};
  }
  function chapterLabel(source){
    const base=displayName(path.parse(source).name).slice(0,120)||'Capítulo';
    let label=base,next=2;
    while([...images.values()].some(entry=>entry.name.toLocaleLowerCase().startsWith((label+' · ').toLocaleLowerCase()))){label=base+' ('+next+')';next++;}
    return label;
  }
  return {
    async listPages() { return [...images.values()].map(entry => ({ id: entry.id, name: entry.name, translated: translated.has(entry.id),...(entry.sortKey?{sortKey:entry.sortKey}:{}) })); },
    async deletePages(ids) {
      if (!Array.isArray(ids) || !ids.length || ids.length > 10000 || ids.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/.test(id))) throw new Error('Lista de remoção inválida.');
      const entries = [...new Set(ids)].map(getImage);
      const files = [];
      // Validate every destination before changing the catalog or any file.
      for (const entry of entries) {
        for (const target of [entry.path, ...['.png', '.webp', '.json'].map(extension => path.join(outputs, entry.id + extension))]) {
          await contained(path.dirname(target));
          try { await contained(target); if (!(await fs.lstat(target)).isFile()) throw new Error('Cópia local inválida.'); files.push(target); }
          catch (error) { if (error.code !== 'ENOENT') throw error; }
        }
      }
      const savedImages = [...images.entries()];
      const savedTranslations = [...translated.entries()];
      for (const entry of entries) { images.delete(entry.id); translated.delete(entry.id); }
      try { await saveCatalog(); }
      catch (error) {
        images.clear(); translated.clear();
        for (const [id, entry] of savedImages) images.set(id, entry);
        for (const [id, entry] of savedTranslations) translated.set(id, entry);
        throw error;
      }
      // Catalog removal is committed. Cleanup failures must not resurrect pages in the reader.
      let cleanupFailed = false;
      for (const target of files) {
        try { await fs.unlink(target); } catch (error) { if (error.code !== 'ENOENT') cleanupFailed = true; }
      }
      return { ok: true, count: entries.length, cleanupFailed };
    },
    async importPaths(paths) {
      if (!Array.isArray(paths) || paths.length > 500 || paths.some(p => typeof p !== 'string' || !path.isAbsolute(p))) throw new Error('Selecione até 500 arquivos de imagens ou capítulos ZIP/CBZ.');
      const result = [];
      const errors = [];
      for (const source of paths) {
        try {
        const extension = path.extname(source).toLowerCase();
        if(extension==='.zip'||extension==='.cbz'){
          const label=chapterLabel(source);
          const report=await readArchive(source,{maxImages:Math.min(500,MAX_LIBRARY_IMAGES-images.size)},async image=>{
            const name=label+' · '+image.relativePath.replaceAll('/',' › ');
            result.push(await addCopy(image.bytes,path.extname(image.relativePath).toLowerCase(),name,label+' · '+image.relativePath.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'')));
          });
          errors.push(...report.errors.map(error=>({name:displayName(label+' · '+error.name),error:error.error})));
          continue;
        }
        if (!IMAGE_TYPES.has(extension)) throw new Error(`Formato não suportado: ${path.basename(source)}`);
        const stat = await fs.stat(source);
        if (!stat.isFile() || stat.size > MAX_IMAGE_BYTES) throw new Error(`Arquivo inválido ou maior que 128 MB: ${path.basename(source)}`);
        const bytes = await fs.readFile(source);
        result.push(await addCopy(bytes,extension,path.basename(source)));
        } catch (error) { errors.push({ name: path.basename(source), error: error.message }); }
      }
      return errors.length ? { pages: result, errors } : result;
    },
    async readImage(id) {
      const entry = getImage(id);
      return { name: entry.name, dataURL: `data:${entry.mime};base64,${(await fs.readFile(entry.path)).toString('base64')}` };
    },
    async loadSettings() {
      try { return JSON.parse(await fs.readFile(path.join(profile, 'settings.json'), 'utf8')); }
      catch (error) { if (error.code === 'ENOENT') return {}; throw new Error('Não foi possível ler as configurações locais.'); }
    },
    async saveSettings(settings) {
      if (!settings || typeof settings !== 'object' || Array.isArray(settings)) throw new Error('Configurações inválidas.');
      const serialized = JSON.stringify(settings, null, 2);
      if (serialized.length > 1024 * 1024) throw new Error('Configurações muito grandes.');
      await fs.writeFile(path.join(profile, 'settings.tmp'), serialized, { mode: 0o600 });
      await fs.rename(path.join(profile, 'settings.tmp'), path.join(profile, 'settings.json'));
      return { ok: true };
    },
    async savePage(page) {
      if (!page || typeof page !== 'object') throw new Error('Página inválida.');
      const entry = getImage(page.id);
      const parsed = parseOutput(page.dataURL);
      const target = path.join(outputs, page.id + parsed.extension);
      const writes = [{ target, bytes: parsed.bytes }];
      if (page.boxes !== undefined) {
        const boxes = JSON.stringify(page.boxes);
        if (typeof boxes !== 'string' || !usableTranslationBoxes(JSON.parse(boxes))) throw new Error('Metadados da página inválidos.');
        if (Buffer.byteLength(boxes) > MAX_METADATA_BYTES) throw new Error('Metadados da página muito grandes.');
        writes.push({ target: path.join(outputs, page.id + '.json'), bytes: boxes });
      }
      await contained(outputs);
      const previous = translated.get(page.id);
      let committed = false;
      try {
        // Stage both files before replacing either; backups remain until the catalog commits.
        for (const write of writes) {
          const token = crypto.randomUUID();
          write.temporary = write.target + '.' + token + '.tmp';
          write.backup = write.target + '.' + token + '.bak';
          try {
            await contained(write.target);
            if (!(await fs.lstat(write.target)).isFile()) throw new Error('Cópia local inválida.');
            await fs.copyFile(write.target, write.backup, 1);
            write.existed = true;
          } catch (error) { if (error.code !== 'ENOENT') throw error; }
          await fs.writeFile(write.temporary, write.bytes, { flag: 'wx', mode: 0o600 });
        }
        for (const write of writes) {
          await fs.rename(write.temporary, write.target);
          write.replaced = true;
        }
        translated.set(page.id, { path: target, mime: parsed.extension === '.png' ? 'image/png' : 'image/webp' });
        await saveCatalog();
        committed = true;
      } catch (error) {
        if (previous) translated.set(page.id, previous); else translated.delete(page.id);
        for (const write of [...writes].reverse()) {
          if (!write.replaced) continue;
          if (write.existed) await fs.rename(write.backup, write.target);
          else await fs.unlink(write.target);
          write.replaced = false;
        }
        throw error;
      } finally {
        // Cleanup after commit must never turn a successful save into an apparent failure.
        for (const write of writes) {
          if (write.temporary) await fs.unlink(write.temporary).catch(() => {});
          if (write.backup && (committed || !write.replaced)) await fs.unlink(write.backup).catch(() => {});
        }
      }
      return { ok: true, id: page.id, name: path.parse(entry.name).name + '-traduzido' + parsed.extension };
    },
    async readTranslated(id) {
      getImage(id);
      const entry = translated.get(id);
      if (!entry) throw new Error('Esta imagem ainda não tem tradução salva.');
      return `data:${entry.mime};base64,${(await fs.readFile(entry.path)).toString('base64')}`;
    },
    async readTranslation(id) {
      getImage(id);
      try {
        if (!translated.has(id)) throw new Error('Tradução não salva.');
        const target = path.join(outputs, id + '.json');
        await contained(target);
        const stat = await fs.stat(target);
        if (!stat.isFile() || stat.size > MAX_METADATA_BYTES) throw new Error('Metadados inválidos.');
        const bytes = await fs.readFile(target);
        if (bytes.length > MAX_METADATA_BYTES) throw new Error('Metadados muito grandes.');
        const boxes = JSON.parse(bytes.toString('utf8'));
        if (!usableTranslationBoxes(boxes)) throw new Error('Caixas de tradução inválidas.');
        return { boxes };
      } catch {
        throw new Error('Não foi possível reutilizar os metadados salvos. Traduza esta página novamente antes de refazer a limpeza.');
      }
    },
    async exportTo(ids, destination) {
      if (!Array.isArray(ids) || ids.length > 500) throw new Error('Lista de exportação inválida.');
      const exported = [];
      for (const id of [...new Set(ids)]) {
        const original = getImage(id);
        const entry = translated.get(id);
        if (!entry) throw new Error(`Tradução não encontrada: ${original.name}`);
        const stem = path.parse(original.name).name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') || 'imagem';
        const extension = path.extname(entry.path);
        let suffix = 0;
        while (true) {
          const name = `${stem}-traduzido${suffix ? '-' + suffix : ''}${extension}`;
          try { await fs.copyFile(entry.path, path.join(destination, name), 1); exported.push(name); break; }
          catch (error) { if (error.code !== 'EEXIST') throw error; suffix++; }
        }
      }
      return { ok: true, count: exported.length, names: exported };
    }
  };
}

async function start() {
  const { app, BrowserWindow, protocol, net, ipcMain, dialog } = require('electron');
  protocol.registerSchemesAsPrivileged([{ scheme: 'quadro', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }]);
  // This profile is intentionally independent of any browser extension profile.
  app.setPath('userData', path.join(app.getPath('appData'), 'Quadro Desktop'));
  if (process.argv.includes('--smoke')) {
    const smokeProfile = process.argv.find(arg => arg.startsWith('--smoke-profile='))?.slice('--smoke-profile='.length) || 'default';
    if (!/^[-a-zA-Z0-9_]+$/.test(smokeProfile)) throw new Error('Perfil de teste inválido.');
    app.setPath('userData', path.join(app.getPath('temp'), 'quadro-desktop-smoke', smokeProfile));
  }
  await app.whenReady();
  const store = await createStore(app.getPath('userData'));
  const fetchModel = await createModelCache(app.getPath('userData'));
  protocol.handle('quadro', async request => {
    try {
      const target = resolveAsset(request.url);
      const root = path.resolve(__dirname);
      const real = await fs.realpath(target);
      const realRoot = await fs.realpath(root);
      const relative = path.relative(realRoot, real);
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Recurso fora do aplicativo.');
      const response = await net.fetch(pathToFileURL(target).href);
      const headers = new Headers(response.headers);
      headers.set('Content-Security-Policy', CSP);
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Cross-Origin-Opener-Policy', 'same-origin');
      headers.set('Cross-Origin-Embedder-Policy', 'require-corp');
      return new Response(response.body, { status: response.status, headers });
    } catch { return new Response('Recurso não encontrado.', { status: 404 }); }
  });
  let window;
  function handle(name, callback) {
    ipcMain.handle('quadro:' + name, async (event, ...args) => {
      const url = new URL(event.senderFrame.url);
      if (url.protocol !== 'quadro:' || url.hostname !== 'app') throw new Error('Origem não autorizada.');
      return callback(...args);
    });
  }
  for (const name of ['listPages','deletePages','importPaths','readImage','loadSettings','saveSettings','savePage','readTranslated','readTranslation']) handle(name, store[name]);
  handle('chooseImages', async () => {
    const result = await dialog.showOpenDialog(window, { title: 'Adicionar imagens ou capítulos', properties: ['openFile','multiSelections'], filters: [{ name: 'Imagens e capítulos ZIP/CBZ', extensions: ['png','jpg','jpeg','webp','gif','bmp','zip','cbz'] },{ name:'Capítulos ZIP/CBZ',extensions:['zip','cbz'] },{name:'Imagens',extensions:['png','jpg','jpeg','webp','gif','bmp']}] });
    return result.canceled ? [] : store.importPaths(result.filePaths);
  });
  handle('exportPages', async ids => {
    const result = await dialog.showOpenDialog(window, { title: 'Exportar imagens traduzidas', properties: ['openDirectory','createDirectory'] });
    return result.canceled ? { ok: false, canceled: true, count: 0 } : store.exportTo(ids, result.filePaths[0]);
  });
  // Use Electron's native networking for service requests, including the
  // system proxy configuration. CLI tests keep the injectable Node transport.
  handle('fetch', (url, options) => fetchRemote(url, options, false, net.fetch.bind(net)));
  handle('fetchModel', fetchModel);
  const createWindow = () => {
    window = new BrowserWindow({ width: 1420, height: 940, minWidth: 980, minHeight: 680, title: 'Quadro Desktop', icon: path.join(__dirname, 'build', 'icon.png'), show: !process.argv.includes('--smoke'), backgroundColor: '#101116', autoHideMenuBar: true, webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true } });
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    window.webContents.on('will-frame-navigate', (event, url) => { if (!String(event.url || url).startsWith('quadro://app/')) event.preventDefault(); });
    window.webContents.session.setPermissionRequestHandler((contents, permission, callback, details) => {
      callback(permission === 'fullscreen' && contents === window.webContents &&
        details.isMainFrame && details.requestingUrl === 'quadro://app/app/index.html');
    });
    window.loadURL('quadro://app/app/index.html');
    return window;
  };
  createWindow();
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
  app.on('window-all-closed', () => app.quit());
}

module.exports = { resolveAsset, validateEndpoint, imageMime, parseOutput, fetchRemote, createStore, createModelCache, CSP };
if (process.versions.electron && process.type === 'browser') start().catch(error => { console.error('Não foi possível abrir o Quadro Desktop:', error.message); process.exitCode = 1; });

const fs = require('node:fs/promises');
const path = require('node:path');
const zlib = require('node:zlib');
const { Writable } = require('node:stream');
const { pipeline } = require('node:stream/promises');
const yauzl = require('yauzl');
const crc32 = require('crc-32');

const DEFAULT_LIMITS = Object.freeze({
  maxArchiveBytes: 1024 ** 3,
  maxTotalBytes: 1024 ** 3,
  maxImageBytes: 128 * 1024 ** 2,
  maxImages: 500,
  maxEntries: 10000,
});
const IMAGE = /\.(?:png|jpe?g|webp|gif|bmp)$/i;
const collator = new Intl.Collator('pt-BR', { numeric: true });

function archiveError(error) {
  if (/multi.disk|disk number|start disk|disk count/i.test(error.message)) {
    return new Error('ZIP dividido em vários discos ou volumes não é suportado. Reúna o capítulo em um único ZIP ou CBZ.');
  }
  return new Error('Não foi possível ler o arquivo ZIP/CBZ. Ele pode estar corrompido, incompleto ou em um formato não suportado.');
}

function normalizedName(entry) {
  const name = yauzl.getFileNameLowLevel(entry.generalPurposeBitFlag, entry.fileNameRaw, entry.extraFields, false);
  if(name.length>1024)throw new Error('Nome de entrada muito extenso dentro do ZIP. A entrada foi ignorada.');
  if (name.includes('\0') || name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) {
    throw new Error('Caminho inseguro dentro do ZIP. A entrada foi ignorada.');
  }
  return path.posix.normalize(name);
}

function nextEntry(zip) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { zip.off('entry', entry); zip.off('end', end); zip.off('error', error); };
    const entry = value => { cleanup(); resolve(value); };
    const end = () => { cleanup(); resolve(null); };
    const error = value => { cleanup(); reject(value); };
    zip.once('entry', entry); zip.once('end', end); zip.once('error', error);
    zip.readEntry();
  });
}

async function readBytes(zip, entry, limits, budget, setActive) {
  if (![0, 8].includes(entry.compressionMethod)) throw new Error('Método de compressão não suportado. Recrie o ZIP usando Deflate ou sem compressão.');
  if (!Number.isSafeInteger(entry.uncompressedSize) || entry.uncompressedSize > limits.maxImageBytes) {
    throw new Error('A imagem excede o limite de tamanho permitido.');
  }
  if (entry.uncompressedSize > limits.maxTotalBytes - budget.bytes) throw new Error('O capítulo excede o limite total de dados descompactados.');
  const source = await new Promise((resolve, reject) => zip.openReadStream(entry, { decodeFileData: false }, (error, stream) => error ? reject(archiveError(error)) : resolve(stream)));
  const chunks = [];
  let size = 0, checksum = 0;
  const sink = new Writable({ write(chunk, encoding, callback) {
    size += chunk.length;
    budget.bytes += chunk.length;
    if (size > entry.uncompressedSize || size > limits.maxImageBytes || budget.bytes > limits.maxTotalBytes) {
      callback(new Error('A imagem excede o tamanho declarado ou o limite de dados descompactados.'));
      return;
    }
    checksum = crc32.buf(chunk, checksum);
    chunks.push(chunk);
    callback();
  } });
  const streams = entry.compressionMethod === 8 ? [source, zlib.createInflateRaw(), sink] : [source, sink];
  setActive(streams);
  try {
    await pipeline(...streams);
  } catch (error) {
    if (/limite|declarado/.test(error.message)) throw error;
    throw new Error('Imagem corrompida ou incompleta dentro do ZIP/CBZ.');
  } finally {
    for (const stream of streams) stream.destroy();
    setActive([]);
  }
  if (size !== entry.uncompressedSize) throw new Error('Imagem incompleta: o tamanho difere do declarado no ZIP.');
  if ((checksum >>> 0) !== entry.crc32) throw new Error('Imagem corrompida: a verificação CRC falhou.');
  return Buffer.concat(chunks, size);
}

/** Reads images without extracting archive paths. The consumer owns image validation/storage. */
async function readArchive(file, options = {}, onImage) {
  if (typeof onImage !== 'function') throw new TypeError('Informe uma função para receber as imagens do arquivo.');
  const limits = { ...DEFAULT_LIMITS };
  for (const name of Object.keys(limits)) {
    if (options[name] !== undefined) limits[name] = options[name];
    if (!Number.isSafeInteger(limits[name]) || limits[name] < 0) throw new Error(`Limite inválido: ${name}.`);
  }
  let stat;
  try { stat = await fs.stat(file); } catch (error) { throw archiveError(error); }
  if (!stat.isFile()) throw new Error('Selecione um arquivo ZIP ou CBZ.');
  if (stat.size > limits.maxArchiveBytes) throw new Error('O arquivo ZIP/CBZ excede o limite de tamanho permitido.');
  let zip;
  try { zip = await yauzl.openPromise(file, { autoClose: false, decodeStrings: false, validateEntrySizes: false }); }
  catch (error) { throw archiveError(error); }
  let fatal, active = [];
  const onError = error => {
    fatal = archiveError(error);
    for (const stream of active) stream.destroy(fatal);
  };
  zip.on('error', onError);
  const errors = [], entries = [];
  let images = 0;
  const budget = { bytes: 0 };
  try {
    if (zip.fileSize > limits.maxArchiveBytes) throw new Error('O arquivo ZIP/CBZ excede o limite de tamanho permitido.');
    if (zip.entryCount > limits.maxEntries) throw new Error('O ZIP/CBZ excede o limite de entradas permitido.');
    let count = 0;
    while (true) {
      let entry;
      try { entry = await nextEntry(zip); } catch (error) { throw archiveError(error); }
      if (!entry) break;
      if (++count > limits.maxEntries) throw new Error('O ZIP/CBZ excede o limite de entradas permitido.');
      let relativePath;
      try { relativePath = normalizedName(entry); }
      catch (error) { errors.push({ name: entry.fileNameRaw.toString('utf8').slice(0,1024), error: error.message }); continue; }
      const parts = relativePath.split('/');
      const mode = (entry.externalFileAttributes >>> 16) & 0xf000;
      if (relativePath.endsWith('/') || mode === 0x4000 || mode === 0xa000 || parts.some(part => part.startsWith('.') || part === '__MACOSX') || !IMAGE.test(relativePath)) continue;
      entries.push({ entry, relativePath });
    }
    if (!entries.length && !errors.length) throw new Error('O ZIP/CBZ não contém imagens compatíveis. Inclua páginas PNG, JPG, WEBP, GIF ou BMP.');
    entries.sort((a, b) => collator.compare(a.relativePath, b.relativePath));
    for (const { entry, relativePath } of entries) {
      if (fatal) throw fatal;
      try {
        if (entry.generalPurposeBitFlag & 0x41) throw new Error('Arquivo criptografado: ZIP/CBZ protegido por senha não é suportado.');
        if (images >= limits.maxImages) throw new Error('O capítulo excede o limite de imagens permitido.');
        const bytes = await readBytes(zip, entry, limits, budget, streams => { active = streams; });
        if (fatal) throw fatal;
        await onImage({ bytes, relativePath, name: path.posix.basename(relativePath) });
        images++;
      } catch (error) {
        if (fatal) throw fatal;
        errors.push({ name: relativePath, error: error.message });
      }
    }
    return { errors, images };
  } finally {
    for (const stream of active) stream.destroy();
    zip.close();
  }
}
module.exports = { readArchive };

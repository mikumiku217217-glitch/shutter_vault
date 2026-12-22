import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const svgPath = path.resolve('public/icon.svg');
const buildDir = path.resolve('build');
fs.mkdirSync(buildDir, { recursive: true });

// 512x512 PNG（タスクバー・ウィンドウ・Electron用）
await sharp(svgPath).resize(512, 512).png().toFile(path.join(buildDir, 'icon.png'));

// Windows マルチサイズ ICO（PNG-in-ICO 形式）
const sizes = [16, 24, 32, 48, 64, 128, 256];
const pngBuffers = await Promise.all(
  sizes.map((size) => sharp(svgPath).resize(size, size).png().toBuffer()),
);

const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0); // reserved
header.writeUInt16LE(1, 2); // type: ICO
header.writeUInt16LE(sizes.length, 4); // image count

const dirEntries = [];
let offset = 6 + sizes.length * 16;

for (let i = 0; i < sizes.length; i++) {
  const size = sizes[i];
  const buf = pngBuffers[i];
  const entry = Buffer.alloc(16);
  entry.writeUInt8(size === 256 ? 0 : size, 0); // width (0 = 256)
  entry.writeUInt8(size === 256 ? 0 : size, 1); // height (0 = 256)
  entry.writeUInt8(0, 2); // color palette
  entry.writeUInt8(0, 3); // reserved
  entry.writeUInt16LE(1, 4); // color planes
  entry.writeUInt16LE(32, 6); // bits per pixel
  entry.writeUInt32LE(buf.length, 8); // size of image data
  entry.writeUInt32LE(offset, 12); // offset of image data
  dirEntries.push(entry);
  offset += buf.length;
}

const icoBuffer = Buffer.concat([header, ...dirEntries, ...pngBuffers]);
fs.writeFileSync(path.join(buildDir, 'icon.ico'), icoBuffer);
console.log('Generated build/icon.png and build/icon.ico successfully.');

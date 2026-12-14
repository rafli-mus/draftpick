// Ikon launcher DraftPick (PNG semua densitas) dari app/icon.svg, memakai 'sharp' milik proyek boostly.
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const require = createRequire('/root/boostly/client/node_modules/.bin/placeholder');
const sharp = require('sharp');
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SVG = readFileSync(join(ROOT, '..', 'app', 'icon.svg'));
const D = { 'mipmap-mdpi': 48, 'mipmap-hdpi': 72, 'mipmap-xhdpi': 96, 'mipmap-xxhdpi': 144, 'mipmap-xxxhdpi': 192 };
for (const [dir, size] of Object.entries(D)) {
  mkdirSync(join(ROOT, 'res', dir), { recursive: true });
  writeFileSync(join(ROOT, 'res', dir, 'ic_launcher.png'), await sharp(SVG, { density: 300 }).resize(size, size).png().toBuffer());
  console.log('✓', dir, size + 'px');
}

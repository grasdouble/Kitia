'use strict';

const fs = require('node:fs/promises');
const { createRequire } = require('node:module');
const path = require('node:path');

const requireWeb = createRequire(path.resolve(__dirname, '../../../../web/package.json'));

async function main(args) {
  const [source] = args;
  if (args.length !== 1 || path.extname(source) !== '.svg') {
    throw new Error('Usage: node export-webp.cjs <announcement.svg>');
  }

  const { Resvg } = requireWeb('@resvg/resvg-js');
  const sharp = requireWeb('sharp');
  const destination = `${source.slice(0, -4)}.webp`;
  const image = new Resvg(await fs.readFile(source), { fitTo: { mode: 'width', value: 1600 } }).render();
  if (image.width !== 1600 || image.height !== 2000) {
    throw new Error(`Announcement must have a 4:5 aspect ratio; got ${image.width} × ${image.height}`);
  }
  const { width, height, size } = await sharp(image.asPng())
    .webp({ lossless: true, effort: 6 })
    .toFile(destination);
  console.log(`${destination}: ${width} × ${height}, ${size} bytes (lossless WebP)`);
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});

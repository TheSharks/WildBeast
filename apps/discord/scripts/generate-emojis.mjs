#!/usr/bin/env node
// Draws every icon in src/emojis/catalog.mts as a grey PNG in src/emojis/icons,
// from the Tabler Icons package. Run it after changing the catalog.
import { copyFile, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'
import { ICON_COLOR, ICON_SIZE, ICONS } from '../src/emojis/catalog.mts'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'src', 'emojis', 'icons')
const tabler = dirname(
  createRequire(import.meta.url).resolve('@tabler/icons/package.json'),
)

const grey = [1, 3, 5].map((at) =>
  Number.parseInt(ICON_COLOR.slice(at, at + 2), 16),
)
const wanted = new Set(Object.values(ICONS).map((icon) => icon.tabler))
await mkdir(out, { recursive: true })
for (const file of await readdir(out))
  if (file.endsWith('.png') && !wanted.has(file.slice(0, -4)))
    await rm(join(out, file))

for (const name of [...wanted].sort()) {
  const svg = await readFile(join(tabler, 'icons', 'outline', `${name}.svg`), 'utf8')
  if (!svg.includes('currentColor'))
    throw new Error(`${name} has no currentColor stroke to recolor`)
  const { data, info } = await sharp(
    Buffer.from(svg.replaceAll('currentColor', ICON_COLOR)),
    // The icons are 24 units wide; draw them at the output size, not scaled up.
    { density: (72 * ICON_SIZE) / 24 },
  )
    .resize(ICON_SIZE, ICON_SIZE)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  // Antialiasing rounds the color of faint edge pixels. Keep the drawn
  // opacity and make every pixel exactly the one grey.
  for (let at = 0; at < data.length; at += 4) data.set(grey, at)
  const png = await sharp(data, { raw: info })
    .png({ compressionLevel: 9 })
    .toBuffer()
  await writeFile(join(out, `${name}.png`), png)
}
// The MIT license asks for its notice to travel with copies of the icons.
await copyFile(join(tabler, 'LICENSE'), join(out, 'LICENSE'))
console.log(`Wrote ${wanted.size} icons to ${out}`)

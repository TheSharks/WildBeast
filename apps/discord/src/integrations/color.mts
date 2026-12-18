import { crc32, deflateSync } from 'node:zlib'

export interface Color {
  red: number
  green: number
  blue: number
}

const HEX = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i
const RGB =
  /^(?:rgb\s*\()?\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*\)?$/i

/** A color written as `#1abc9c`, `1abc9c`, `#abc`, `rgb(26, 188, 156)` or `26 188 156`. */
export function parseColor(input: string): Color | undefined {
  const text = input.trim()
  const hex = HEX.exec(text)
  if (hex) {
    const digits =
      hex[1].length === 3
        ? [...hex[1]].map((digit) => digit + digit).join('')
        : hex[1]
    const value = Number.parseInt(digits, 16)
    return { red: value >> 16, green: (value >> 8) & 0xff, blue: value & 0xff }
  }
  const rgb = RGB.exec(text)
  if (!rgb) return undefined
  const [red, green, blue] = [rgb[1], rgb[2], rgb[3]].map(Number)
  if (red > 255 || green > 255 || blue > 255) return undefined
  return { red, green, blue }
}

export function randomColor(): Color {
  const value = Math.floor(Math.random() * 0x1000000)
  return { red: value >> 16, green: (value >> 8) & 0xff, blue: value & 0xff }
}

export function toInteger({ red, green, blue }: Color): number {
  return (red << 16) | (green << 8) | blue
}

export function toHex(color: Color): string {
  return `#${toInteger(color).toString(16).padStart(6, '0').toUpperCase()}`
}

/** Hue in degrees, saturation and lightness in percent. */
export function toHsl({ red, green, blue }: Color): [number, number, number] {
  const r = red / 255
  const g = green / 255
  const b = blue / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const lightness = (max + min) / 2
  const delta = max - min
  if (delta === 0) return [0, 0, Math.round(lightness * 100)]
  const saturation = delta / (1 - Math.abs(2 * lightness - 1))
  const hue =
    max === r
      ? ((g - b) / delta + 6) % 6
      : max === g
        ? (b - r) / delta + 2
        : (r - g) / delta + 4
  return [
    Math.round(hue * 60) % 360,
    Math.round(saturation * 100),
    Math.round(lightness * 100),
  ]
}

function chunk(type: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  const framed = Buffer.alloc(body.length + 8)
  framed.writeUInt32BE(data.length, 0)
  body.copy(framed, 4)
  framed.writeUInt32BE(crc32(body), body.length + 4)
  return framed
}

/** A square PNG filled with one color, small enough to build per request. */
export function swatch(color: Color, size = 128): Buffer {
  const header = Buffer.alloc(13)
  header.writeUInt32BE(size, 0)
  header.writeUInt32BE(size, 4)
  // 8 bits per channel, truecolor, default compression and filter, no interlace.
  header.set([8, 2, 0, 0, 0], 8)
  // Each row is a filter byte followed by its pixels.
  const row = Buffer.alloc(1 + size * 3)
  for (let x = 0; x < size; x++)
    row.set([color.red, color.green, color.blue], 1 + x * 3)
  const pixels = Buffer.concat(Array.from({ length: size }, () => row))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(pixels)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

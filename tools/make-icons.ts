/** Renders the PWA icons from the parsnip sprite (springobjects.png, 16x16 cell 24), nearest-neighbour scaled. */
import sharp from 'sharp';

const SRC = 'public/game-data/stardew/textures/Maps/springobjects.png';
const BG = '#2b2119'; // app --bar colour
const CELL = 24, COLS = 24;

async function icon(file: string, size: number, spriteFraction: number) {
  const sprite = await sharp(SRC)
    .extract({ left: (CELL % COLS) * 16, top: Math.floor(CELL / COLS) * 16, width: 16, height: 16 })
    .resize(Math.round(size * spriteFraction), Math.round(size * spriteFraction), { kernel: 'nearest' })
    .toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: sprite, gravity: 'center' }])
    .png().toFile(`public/${file}`);
}

await icon('icon-192.png', 192, 0.75);
await icon('icon-512.png', 512, 0.75);
await icon('icon-maskable-512.png', 512, 0.5); // inside the 80% safe zone
await icon('apple-touch-icon.png', 180, 0.75);

/** A catalog item's sprite (with overlays and tints) drawn pixel-crisp into a small canvas. */
import { memo, useEffect, useRef } from 'react';
import { assetUrl } from '../stardew/data/load';
import type { CatalogItem, SpriteRef } from '../stardew/data/types';

const images = new Map<string, Promise<HTMLImageElement | null>>();
function image(rel: string): Promise<HTMLImageElement | null> {
  let p = images.get(rel);
  if (!p) {
    const img = new Image();
    img.src = assetUrl(rel);
    p = img.decode().then(() => img, () => null);
    images.set(rel, p);
  }
  return p;
}

function parts(ref: SpriteRef, out: SpriteRef[] = []): SpriteRef[] {
  for (const u of ref.underlays ?? []) parts(u, out);
  out.push(ref);
  for (const o of ref.overlays ?? []) parts(o, out);
  return out;
}

/** Draw a source rect into (dx, dy, dw, dh), mirrored in place when flipX. */
function blit(ctx: CanvasRenderingContext2D, img: CanvasImageSource, p: SpriteRef, sx: number, sy: number, dx: number, dy: number, dw: number, dh: number) {
  if (!p.flipX) { ctx.drawImage(img, sx, sy, p.w, p.h, dx, dy, dw, dh); return; }
  ctx.save();
  ctx.translate(dx + dw, dy);
  ctx.scale(-1, 1);
  ctx.drawImage(img, sx, sy, p.w, p.h, 0, 0, dw, dh);
  ctx.restore();
}

export const ItemIcon = memo(function ItemIcon({ item, size = 40 }: { item: CatalogItem; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    const list = parts(item.sprite);
    void Promise.all(list.map((p) => image(p.texture))).then((imgs) => {
      const canvas = ref.current;
      if (!live || !canvas) return;
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(size * dpr);
      canvas.height = Math.round(size * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const minX = Math.min(...list.map((p) => p.offsetX)), minY = Math.min(...list.map((p) => p.offsetY));
      const maxX = Math.max(...list.map((p) => p.offsetX + p.w)), maxY = Math.max(...list.map((p) => p.offsetY + p.h));
      const fit = Math.min(canvas.width / (maxX - minX), canvas.height / (maxY - minY));
      const scale = fit >= 1 ? Math.floor(fit) : fit;
      const ox = (canvas.width - (maxX - minX) * scale) / 2 - minX * scale;
      const oy = (canvas.height - (maxY - minY) * scale) / 2 - minY * scale;
      ctx.imageSmoothingEnabled = false;
      list.forEach((p, i) => {
        const img = imgs[i];
        if (!img) return;
        const dx = ox + p.offsetX * scale, dy = oy + p.offsetY * scale, dw = p.w * scale, dh = p.h * scale;
        if (!p.tint) { blit(ctx, img, p, p.x, p.y, dx, dy, dw, dh); return; }
        // Multiply tint, masked to the part's own pixels.
        const t = document.createElement('canvas');
        t.width = p.w; t.height = p.h;
        const tc = t.getContext('2d')!;
        tc.drawImage(img, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
        tc.globalCompositeOperation = 'multiply';
        tc.fillStyle = p.tint;
        tc.fillRect(0, 0, p.w, p.h);
        tc.globalCompositeOperation = 'destination-in';
        tc.drawImage(img, p.x, p.y, p.w, p.h, 0, 0, p.w, p.h);
        blit(ctx, t, p, 0, 0, dx, dy, dw, dh);
      });
    });
    return () => { live = false; };
  }, [item, size]);
  return <canvas ref={ref} className="item-icon" style={{ width: size, height: size }} aria-hidden="true" />;
});

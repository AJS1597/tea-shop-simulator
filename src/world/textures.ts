import * as THREE from 'three';
import { copy } from '../ui/copy';

const textureCache = new Map<string, THREE.CanvasTexture>();

export function canvasTexture(
  key: string,
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void,
): THREE.CanvasTexture {
  const hit = textureCache.get(key);
  if (hit) return hit;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (ctx) draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  textureCache.set(key, tex);
  return tex;
}

export function textTexture(
  text: string,
  opts: { w?: number; h?: number; bg?: string; fg?: string; size?: number; bold?: boolean; border?: string; font?: string } = {},
): THREE.CanvasTexture {
  const w = opts.w ?? 256;
  const h = opts.h ?? 128;
  const bg = opts.bg ?? '#f6ecd8';
  const fg = opts.fg ?? '#2e2921';
  const size = opts.size ?? Math.floor(h * 0.46);
  const bold = opts.bold ?? true;
  const border = opts.border ?? '';
  const font = opts.font ?? "Georgia, 'Times New Roman', serif";
  const key = `txt:${text}:${w}:${h}:${bg}:${fg}:${size}:${bold}:${border}:${font}`;
  return canvasTexture(key, w, h, (ctx) => {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    // Subtle paper grain so printed labels do not look like flat digital blocks.
    for (let i = 0; i < 140; i++) {
      const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
      const y = (Math.sin(i * 78.233) * 12543.123) % 1;
      ctx.fillStyle = `rgba(60, 45, 25, ${0.015 + (i % 3) * 0.008})`;
      ctx.fillRect(Math.abs(x) * w, Math.abs(y) * h, 2 + (i % 3), 1);
    }
    if (border) {
      ctx.strokeStyle = border;
      ctx.lineWidth = Math.max(2, h * 0.05);
      ctx.strokeRect(ctx.lineWidth / 2, ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
    }
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `${bold ? '700' : '500'} ${size}px ${font}`;
    const lines = text.split('\n');
    const lh = size * 1.15;
    const startY = h / 2 - ((lines.length - 1) * lh) / 2;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, startY + i * lh, w * 0.9);
    });
  });
}

function rand(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function woodTexture(): THREE.CanvasTexture {
  return canvasTexture('wood-floor', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#c4945c';
    ctx.fillRect(0, 0, w, h);
    const plankH = 64;
    const rows = h / plankH;
    for (let row = 0; row < rows; row++) {
      const y = row * plankH;
      const base = 178 + Math.floor(rand(row * 7.1) * 26);
      ctx.fillStyle = `rgb(${base + 18}, ${base - 22}, ${base - 78})`;
      ctx.fillRect(0, y, w, plankH);
      // Long soft grain streaks.
      for (let s = 0; s < 16; s++) {
        const gy = y + 5 + rand(row * 31 + s * 5.3) * (plankH - 10);
        const alpha = 0.05 + rand(row * 13 + s) * 0.12;
        ctx.strokeStyle = rand(s + row) > 0.5 ? `rgba(96, 60, 30, ${alpha})` : `rgba(255, 224, 176, ${alpha * 0.8})`;
        ctx.lineWidth = 1 + (s % 2);
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= w; x += 32) {
          ctx.lineTo(x, gy + Math.sin((x + s * 37 + row * 81) / 42) * 2.2);
        }
        ctx.stroke();
      }
      // Knots.
      if (rand(row * 3.7 + 2) > 0.45) {
        const kx = 40 + rand(row * 9.3 + 4) * (w - 80);
        const ky = y + 16 + rand(row * 5.1) * 28;
        for (let ring = 3; ring >= 1; ring--) {
          ctx.strokeStyle = `rgba(88, 55, 28, ${0.1 + ring * 0.05})`;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.ellipse(kx, ky, ring * 4.5, ring * 2.5, 0.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
      // Dark plank seam and bevel highlight.
      ctx.fillStyle = 'rgba(72, 45, 22, 0.75)';
      ctx.fillRect(0, y, w, 2.5);
      ctx.fillStyle = 'rgba(255, 234, 194, 0.22)';
      ctx.fillRect(0, y + 2.5, w, 1.4);
      const offset = (row % 3) * 86 + 12;
      for (let x = offset; x < w; x += 170) {
        ctx.fillStyle = 'rgba(70, 43, 22, 0.72)';
        ctx.fillRect(x, y, 2.5, plankH);
        ctx.fillStyle = 'rgba(255, 232, 190, 0.15)';
        ctx.fillRect(x + 2.5, y, 1.2, plankH);
      }
    }
  });
}

export function backFloorTexture(): THREE.CanvasTexture {
  return canvasTexture('back-floor', 512, 512, (ctx, w, h) => {
    const cell = 128;
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        const alt = ((x / cell + y / cell) % 2) === 0;
        const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        if (alt) {
          grad.addColorStop(0, '#cfc2aa');
          grad.addColorStop(1, '#b9ab92');
        } else {
          grad.addColorStop(0, '#8e9d8d');
          grad.addColorStop(1, '#78897b');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cell, cell);
        // Terrazzo-like flecks.
        for (let i = 0; i < 28; i++) {
          const fx = x + 6 + rand(x * 0.31 + y + i * 3.1) * (cell - 12);
          const fy = y + 6 + rand(y * 0.17 + x + i * 7.7) * (cell - 12);
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 248, 232, 0.22)' : 'rgba(72, 64, 50, 0.13)';
          ctx.beginPath();
          ctx.ellipse(fx, fy, 1.5 + (i % 3), 0.9 + (i % 2), i * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = 'rgba(255, 250, 238, 0.18)';
        ctx.fillRect(x + 2, y + 2, cell - 4, 3);
      }
    }
    ctx.strokeStyle = '#8a7d68';
    ctx.lineWidth = 3;
    for (let i = 0; i <= w; i += cell) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, i);
      ctx.lineTo(w, i);
      ctx.stroke();
    }
  });
}

export function rugTexture(): THREE.CanvasTexture {
  return canvasTexture('rug', 512, 512, (ctx, w, h) => {
    // Rich woven rug: outer borders, corner rosettes, diamond field and central medallion.
    ctx.fillStyle = '#9d4a37';
    ctx.fillRect(0, 0, w, h);
    const bands: [number, string, number][] = [
      [10, '#d7b47b', 10],
      [24, '#274e4a', 12],
      [40, '#e6c997', 6],
      [52, '#b9614a', 14],
    ];
    for (const [inset, color, width] of bands) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    }
    // Dashed embroidery in the dark band.
    ctx.strokeStyle = '#e8d2a4';
    ctx.lineWidth = 4;
    ctx.setLineDash([10, 14]);
    ctx.strokeRect(24, 24, w - 48, h - 48);
    ctx.setLineDash([]);

    // Field lattice.
    ctx.save();
    ctx.beginPath();
    ctx.rect(62, 62, w - 124, h - 124);
    ctx.clip();
    ctx.strokeStyle = 'rgba(238, 207, 152, 0.42)';
    ctx.lineWidth = 3;
    for (let i = -w; i < w * 2; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + w, h);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i - w, h);
      ctx.stroke();
    }
    ctx.fillStyle = '#c26f52';
    for (let y = 96; y < h - 70; y += 64) {
      for (let x = 96; x < w - 70; x += 64) {
        const ox = (Math.floor(y / 64) % 2) * 32;
        ctx.beginPath();
        ctx.moveTo(x + ox, y - 15);
        ctx.lineTo(x + ox + 15, y);
        ctx.lineTo(x + ox, y + 15);
        ctx.lineTo(x + ox - 15, y);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.restore();

    // Central medallion.
    const cx = w / 2;
    const cy = h / 2;
    const medallion = (rx: number, ry: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * Math.PI * 2;
        const wave = 1 + 0.1 * Math.cos(a * 8);
        const px = cx + Math.cos(a) * rx * wave;
        const py = cy + Math.sin(a) * ry * wave;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    };
    medallion(128, 104, '#274e4a');
    medallion(108, 86, '#d7b47b');
    medallion(86, 68, '#b2533c');
    medallion(58, 44, '#e9d3a8');
    medallion(30, 23, '#2f6760');
    // Corner rosettes.
    for (const [x, y] of [
      [86, 86],
      [w - 86, 86],
      [86, h - 86],
      [w - 86, h - 86],
    ] as [number, number][]) {
      ctx.fillStyle = '#274e4a';
      ctx.beginPath();
      ctx.arc(x, y, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#e3c28a';
      ctx.beginPath();
      ctx.arc(x, y, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#a9503a';
      ctx.beginPath();
      ctx.arc(x, y, 10, 0, Math.PI * 2);
      ctx.fill();
    }
    // Woven fibre texture overlay.
    for (let i = 0; i < 2600; i++) {
      const x = rand(i * 1.3) * w;
      const y = rand(i * 2.7 + 5) * h;
      ctx.fillStyle = i % 2 ? 'rgba(255, 240, 214, 0.05)' : 'rgba(40, 22, 14, 0.06)';
      ctx.fillRect(x, y, 5, 1.5);
    }
  });
}

export function expansionTexture(): THREE.CanvasTexture {
  return canvasTexture('expansion', 512, 512, (ctx, w, h) => {
    ctx.fillStyle = '#d9cfbd';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#bfb29c';
    ctx.lineWidth = 18;
    for (let i = -h; i < w + h; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i + h, h);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(251,245,231,0.94)';
    ctx.fillRect(w / 2 - 180, h / 2 - 38, 360, 76);
    ctx.strokeStyle = '#8b7b64';
    ctx.lineWidth = 4;
    ctx.strokeRect(w / 2 - 172, h / 2 - 30, 344, 60);
    ctx.fillStyle = '#5d5344';
    ctx.font = "700 40px Georgia, 'Times New Roman', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(copy.world3d.expansion, w / 2, h / 2 + 2);
  });
}

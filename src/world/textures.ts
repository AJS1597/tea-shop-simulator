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
  return canvasTexture('rug', 1024, 1024, (ctx, w, h) => {
    // Flat-woven kilim rug with stitched geometric flowers and a visible weave.
    ctx.fillStyle = '#7f3527';
    ctx.fillRect(0, 0, w, h);
    const ring = (inset: number, width: number, col: string) => {
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
    };
    ring(10, 20, '#e3c892');
    ring(38, 38, '#2c5a55');
    ring(66, 14, '#d9b577');
    // Cross-stitch marks in the dark teal band.
    ctx.strokeStyle = '#e8d7b0';
    ctx.lineWidth = 3;
    const stitch = (x: number, y: number) => {
      ctx.beginPath();
      ctx.moveTo(x - 6, y - 6);
      ctx.lineTo(x + 6, y + 6);
      ctx.moveTo(x + 6, y - 6);
      ctx.lineTo(x - 6, y + 6);
      ctx.stroke();
    };
    for (let i = 96; i <= w - 96; i += 34) {
      stitch(i, 38);
      stitch(i, h - 38);
      stitch(38, i);
      stitch(w - 38, i);
    }
    // Inner field.
    ctx.fillStyle = '#9a4332';
    ctx.fillRect(80, 80, w - 160, h - 160);
    // Fine weave threads, kept faint so the pattern stays crisp.
    for (let y = 82; y < h - 80; y += 5) {
      ctx.fillStyle = 'rgba(255, 232, 196, 0.045)';
      ctx.fillRect(80, y, w - 160, 2);
      ctx.fillStyle = 'rgba(45, 20, 12, 0.06)';
      ctx.fillRect(80, y + 2, w - 160, 1);
    }
    for (let x = 82; x < w - 80; x += 6) {
      ctx.fillStyle = 'rgba(40, 18, 12, 0.05)';
      ctx.fillRect(x, 80, 2, h - 160);
    }
    // Small patchwork diamonds scattered over the field.
    const diamond = (cx: number, cy: number, rx: number, ry: number, col: string) => {
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(cx, cy - ry);
      ctx.lineTo(cx + rx, cy);
      ctx.lineTo(cx, cy + ry);
      ctx.lineTo(cx - rx, cy);
      ctx.closePath();
      ctx.fill();
    };
    const fieldCols = ['#e3c892', '#2c5a55', '#d9b577', '#c26f52'];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 7; gx++) {
        const cx = 180 + gx * 110;
        const cy = 180 + gy * 110;
        if (Math.hypot(cx - w / 2, cy - h / 2) < 230) continue;
        if (cx < 160 || cx > w - 160 || cy < 160 || cy > h - 160) continue;
        const col = fieldCols[(gx + gy * 2) % fieldCols.length]!;
        diamond(cx, cy, 14, 14, col);
        diamond(cx, cy, 5, 5, '#9a4332');
        if ((gx + gy) % 2 === 0) {
          diamond(cx, cy - 34, 5, 8, col);
          diamond(cx, cy + 34, 5, 8, col);
          diamond(cx - 34, cy, 8, 5, col);
          diamond(cx + 34, cy, 8, 5, col);
        }
      }
    }
    // Corner stitched flowers: four flat petals around a button centre.
    const flower = (cx: number, cy: number, petal: number, c1: string, c2: string) => {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const px = cx + Math.cos(a) * petal * 0.62;
        const py = cy + Math.sin(a) * petal * 0.62;
        diamond(px, py, petal * 0.42, petal * 0.42, i % 2 ? c1 : c2);
      }
      diamond(cx, cy, petal * 0.34, petal * 0.34, '#e3c892');
      diamond(cx, cy, petal * 0.16, petal * 0.16, '#2c5a55');
    };
    for (const [fx, fy] of [
      [150, 150],
      [w - 150, 150],
      [150, h - 150],
      [w - 150, h - 150],
    ] as [number, number][]) {
      flower(fx, fy, 46, '#e3c892', '#c26f52');
    }
    // Central stepped medallion with stitched rosette.
    const cx = w / 2;
    const cy = h / 2;
    diamond(cx, cy, 270, 270, '#2c5a55');
    diamond(cx, cy, 240, 240, '#d9b577');
    diamond(cx, cy, 214, 214, '#7f3527');
    diamond(cx, cy, 186, 186, '#e3c892');
    diamond(cx, cy, 160, 160, '#9a4332');
    // Zigzag stitches around the medallion.
    ctx.strokeStyle = '#e8d7b0';
    ctx.lineWidth = 5;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const rr = i % 2 === 0 ? 230 : 212;
      const px = cx + Math.cos(a) * rr;
      const py = cy + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.stroke();
    flower(cx, cy, 122, '#e3c892', '#d9b577');
    for (const [ox, oy] of [
      [0, -176],
      [0, 176],
      [-176, 0],
      [176, 0],
    ] as [number, number][]) {
      flower(cx + ox * 1.28, cy + oy * 1.28, 38, '#d9b577', '#e3c892');
    }
    // Subtle woven crosshatch over the whole rug to finish the cloth.
    ctx.strokeStyle = 'rgba(40, 18, 12, 0.07)';
    ctx.lineWidth = 1;
    for (let i = 0; i < w; i += 8) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, h);
      ctx.stroke();
    }
  });
}

export function clockFaceTexture(): THREE.CanvasTexture {
  return canvasTexture('clockface', 256, 256, (ctx, w, h) => {
    const c = w / 2;
    ctx.fillStyle = '#2f2016';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ead2';
    ctx.beginPath();
    ctx.arc(c, c, 116, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#c9a35a';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(c, c, 111, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = '#2e6b63';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, 100, 0, Math.PI * 2);
    ctx.stroke();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const long = i % 5 === 0;
      const r0 = 100 - (long ? 15 : 8);
      ctx.strokeStyle = '#2e2921';
      ctx.lineWidth = long ? 4 : 2;
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * r0, c + Math.sin(a) * r0);
      ctx.lineTo(c + Math.cos(a) * 95, c + Math.sin(a) * 95);
      ctx.stroke();
    }
    ctx.fillStyle = '#2e2921';
    ctx.font = "700 26px Georgia, 'Times New Roman', serif";
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('12', c, 48);
    ctx.fillText('3', w - 50, c);
    ctx.fillText('6', c, h - 48);
    ctx.fillText('9', 50, c);
    const hand = (minute: number, len: number, width: number, col: string) => {
      const a = (minute / 60) * Math.PI * 2 - Math.PI / 2;
      ctx.strokeStyle = col;
      ctx.lineWidth = width;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(c - Math.cos(a) * 10, c - Math.sin(a) * 10);
      ctx.lineTo(c + Math.cos(a) * len, c + Math.sin(a) * len);
      ctx.stroke();
    };
    hand(610, 54, 7, '#2e2921');
    hand(10, 78, 5, '#2e2921');
    hand(32, 88, 2, '#b2533c');
    ctx.fillStyle = '#c9a35a';
    ctx.beginPath();
    ctx.arc(c, c, 8, 0, Math.PI * 2);
    ctx.fill();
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

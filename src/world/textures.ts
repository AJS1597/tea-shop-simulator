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
  return canvasTexture('wood-floor', 1024, 1024, (ctx, w, h) => {
    ctx.fillStyle = '#c4945c';
    ctx.fillRect(0, 0, w, h);
    const rows = 16;
    const plankH = h / rows;
    for (let row = 0; row < rows; row++) {
      const y = row * plankH;
      // Each board gets its own honey-oak tone.
      const t = rand(row * 7.13 + 1.7);
      const r = Math.round(181 + t * 24);
      const g = Math.round(137 + t * 22);
      const b = Math.round(84 + t * 20);
      ctx.fillStyle = `rgb(${r}, ${g}, ${b})`;
      ctx.fillRect(0, y, w, plankH);
      // Broad tonal bands.
      for (let s = 0; s < 5; s++) {
        const by = y + 4 + rand(row * 17.3 + s * 3.1) * (plankH - 8);
        const bh = 5 + rand(row * 5.9 + s) * 16;
        ctx.fillStyle = s % 2 ? `rgba(255, 224, 176, ${0.035 + rand(s + row) * 0.05})` : `rgba(104, 64, 32, ${0.04 + rand(s * 2 + row) * 0.06})`;
        ctx.fillRect(0, by, w, bh);
      }
      // Fine grain streaks.
      for (let s = 0; s < 26; s++) {
        const gy = y + 3 + rand(row * 31.7 + s * 5.3) * (plankH - 6);
        const alpha = 0.04 + rand(row * 13.3 + s * 1.7) * 0.11;
        const dark = rand(s * 1.9 + row * 3.7) > 0.42;
        ctx.strokeStyle = dark ? `rgba(92, 57, 28, ${alpha})` : `rgba(255, 226, 178, ${alpha * 0.75})`;
        ctx.lineWidth = 0.8 + (s % 3) * 0.5;
        ctx.beginPath();
        ctx.moveTo(0, gy);
        for (let x = 0; x <= w; x += 36) {
          ctx.lineTo(x, gy + Math.sin((x + s * 53 + row * 97) / 74) * 2.6 + Math.sin((x + s * 17) / 23) * 0.8);
        }
        ctx.stroke();
      }
      // Tiny pore specks along the grain.
      for (let s = 0; s < 40; s++) {
        const px = rand(row * 41.3 + s * 2.7) * w;
        const py = y + 6 + rand(row * 23.1 + s * 4.9) * (plankH - 12);
        ctx.fillStyle = `rgba(88, 54, 28, ${0.08 + rand(s + row * 2) * 0.12})`;
        ctx.fillRect(px, py, 3 + rand(s * 3) * 6, 1);
      }
      // Occasional knots with concentric rings.
      if (rand(row * 3.77 + 2) > 0.42) {
        const kx = 60 + rand(row * 9.31 + 4) * (w - 120);
        const ky = y + plankH * (0.35 + rand(row * 5.17) * 0.3);
        const kr = 5 + rand(row * 2.3) * 5;
        for (let ring = 4; ring >= 1; ring--) {
          ctx.strokeStyle = `rgba(84, 52, 26, ${0.1 + (5 - ring) * 0.06})`;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(kx, ky, kr * ring * 0.72, kr * ring * 0.4, 0.25, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.fillStyle = 'rgba(70, 42, 20, 0.36)';
        ctx.beginPath();
        ctx.ellipse(kx, ky, kr * 0.5, kr * 0.3, 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      // Beveled seam: dark gap, soft highlight and shadow lip.
      ctx.fillStyle = 'rgba(62, 38, 18, 0.78)';
      ctx.fillRect(0, y, w, 3);
      ctx.fillStyle = 'rgba(255, 236, 198, 0.25)';
      ctx.fillRect(0, y + 3, w, 2);
      ctx.fillStyle = 'rgba(62, 38, 18, 0.32)';
      ctx.fillRect(0, y + plankH - 2.2, w, 2.2);
      // Butt joints, staggered per row and wrapped across the tile.
      const step = 210 + Math.floor(rand(row * 4.1 + 2) * 130);
      const off = Math.floor(rand(row * 11.7 + 0.4) * step);
      for (let x = off; x < w + step; x += step) {
        const jx = x % w;
        ctx.fillStyle = 'rgba(60, 36, 17, 0.78)';
        ctx.fillRect(jx, y, 2.5, plankH);
        ctx.fillStyle = 'rgba(255, 234, 194, 0.18)';
        ctx.fillRect(jx + 2.5, y + 3, 1.4, plankH - 5);
      }
    }
    // Gentle overall sheen variation.
    const sheen = ctx.createLinearGradient(0, 0, w, h);
    sheen.addColorStop(0, 'rgba(255, 236, 200, 0.06)');
    sheen.addColorStop(0.5, 'rgba(255, 236, 200, 0)');
    sheen.addColorStop(1, 'rgba(70, 40, 18, 0.06)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, w, h);
  });
}

export function backFloorTexture(): THREE.CanvasTexture {
  return canvasTexture('back-floor', 1024, 1024, (ctx, w, h) => {
    const cell = 256;
    for (let y = 0; y < h; y += cell) {
      for (let x = 0; x < w; x += cell) {
        const alt = ((x / cell + y / cell) % 2) === 0;
        const grad = ctx.createLinearGradient(x, y, x + cell, y + cell);
        if (alt) {
          grad.addColorStop(0, '#d3c6ad');
          grad.addColorStop(0.5, '#c6b89e');
          grad.addColorStop(1, '#b4a58b');
        } else {
          grad.addColorStop(0, '#93a291');
          grad.addColorStop(0.5, '#879788');
          grad.addColorStop(1, '#748577');
        }
        ctx.fillStyle = grad;
        ctx.fillRect(x, y, cell, cell);
        // Soft cloudy mottling inside each tile.
        for (let i = 0; i < 4; i++) {
          const cx = x + 30 + rand(x * 0.07 + y * 0.03 + i * 5.1) * (cell - 60);
          const cy = y + 30 + rand(y * 0.09 + x * 0.02 + i * 7.3) * (cell - 60);
          const cr = 36 + rand(i + x * 0.01 + y * 0.02) * 48;
          const mg = ctx.createRadialGradient(cx, cy, 0, cx, cy, cr);
          mg.addColorStop(0, alt ? 'rgba(255,250,238,0.16)' : 'rgba(220,236,224,0.14)');
          mg.addColorStop(1, 'rgba(255,250,238,0)');
          ctx.fillStyle = mg;
          ctx.fillRect(x, y, cell, cell);
        }
        // Terrazzo chips and flecks.
        for (let i = 0; i < 110; i++) {
          const fx = x + 8 + rand(x * 0.31 + y + i * 3.1) * (cell - 16);
          const fy = y + 8 + rand(y * 0.17 + x + i * 7.7) * (cell - 16);
          ctx.fillStyle = i % 3 === 0 ? 'rgba(255, 249, 234, 0.26)' : i % 3 === 1 ? 'rgba(72, 64, 50, 0.14)' : 'rgba(150, 130, 100, 0.12)';
          ctx.beginPath();
          ctx.ellipse(fx, fy, 1.2 + (i % 4) * 0.8, 0.8 + (i % 3) * 0.5, i * 0.7, 0, Math.PI * 2);
          ctx.fill();
        }
        // Raised tile edge: highlight top-left, shadow bottom-right.
        ctx.fillStyle = 'rgba(255, 250, 238, 0.22)';
        ctx.fillRect(x + 4, y + 4, cell - 8, 4);
        ctx.fillRect(x + 4, y + 4, 4, cell - 8);
        ctx.fillStyle = 'rgba(64, 52, 38, 0.2)';
        ctx.fillRect(x + 4, y + cell - 8, cell - 8, 4);
        ctx.fillRect(x + cell - 8, y + 4, 4, cell - 8);
      }
    }
    ctx.strokeStyle = 'rgba(112, 100, 82, 0.9)';
    ctx.lineWidth = 5;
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

/** Near-white shingle pattern; tint it with the material colour for roof tiles. */
export function roofTexture(): THREE.CanvasTexture {
  return canvasTexture('roof-shingle', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f4f0e8';
    ctx.fillRect(0, 0, w, h);
    const rows = 4;
    const rh = h / rows;
    const cols = 4;
    const cw = w / cols;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const off = (r % 2) * cw * 0.5;
      ctx.fillStyle = 'rgba(70, 62, 54, 0.5)';
      ctx.fillRect(0, y, w, rh);
      for (let c = -1; c <= cols; c++) {
        const x = c * cw + off;
        const tone = 0.86 + rand(r * 7.3 + c * 2.9 + 1.3) * 0.14;
        const v = Math.round(250 * tone);
        ctx.fillStyle = `rgb(${v}, ${Math.round(v * 0.985)}, ${Math.round(v * 0.95)})`;
        ctx.fillRect(x + 2, y + 2, cw - 4, rh - 5);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.35)';
        ctx.fillRect(x + 2, y + 2, cw - 4, 2);
        ctx.fillStyle = 'rgba(48, 40, 32, 0.32)';
        ctx.fillRect(x + cw - 3, y + 2, 2, rh - 5);
      }
      ctx.fillStyle = 'rgba(40, 32, 26, 0.42)';
      ctx.fillRect(0, y + rh - 4, w, 4);
    }
  });
}

/** Near-white clapboard pattern; tint it with the material colour for house walls. */
export function sidingTexture(): THREE.CanvasTexture {
  return canvasTexture('house-siding', 256, 256, (ctx, w, h) => {
    ctx.fillStyle = '#f7f4ee';
    ctx.fillRect(0, 0, w, h);
    const rows = 8;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rh;
      const t = rand(r * 5.3 + 0.9);
      const c = Math.round(234 + t * 18);
      ctx.fillStyle = `rgb(${c}, ${c}, ${Math.min(255, c - 4)})`;
      ctx.fillRect(0, y, w, rh);
      // Soft grain streaks along the board.
      for (let s = 0; s < 10; s++) {
        const gy = y + 4 + rand(r * 9.1 + s * 2.3) * (rh - 8);
        ctx.fillStyle = s % 2 ? `rgba(255,255,255,${0.03 + rand(s) * 0.03})` : `rgba(90,80,70,${0.03 + rand(s + r) * 0.04})`;
        ctx.fillRect(0, gy, w, 1 + (s % 2));
      }
      // Lap shadow under each board and a soft top highlight.
      ctx.fillStyle = 'rgba(54, 46, 38, 0.3)';
      ctx.fillRect(0, y + rh - 5, w, 5);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.4)';
      ctx.fillRect(0, y + 1, w, 2);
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

import * as THREE from 'three';
import type { Look } from '../tones.ts';

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

function draw(size: number, paint: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  paint(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  return texture;
}

/** Damp patches and long drips. */
function stain(g: CanvasRenderingContext2D, size: number, amount: number): void {
  for (let i = 0; i < 26 * amount; i++) {
    const [x, y, r] = [Math.random() * size, Math.random() * size, (0.04 + Math.random() * 0.16) * size];
    const blot = g.createRadialGradient(x, y, 0, x, y, r);
    blot.addColorStop(0, 'rgba(12, 9, 5, 0.34)');
    blot.addColorStop(1, 'rgba(12, 9, 5, 0)');
    g.fillStyle = blot;
    g.fillRect(x - r, y - r, r * 2, r * 2);
    g.fillStyle = 'rgba(12, 8, 5, 0.16)';
    g.fillRect(x, y, 1 + Math.random() * 3, r * 3);
  }
}

/** Overlapping deco fans, two rows to a tile. */
export function wallpaper({ wallpaper: base, wallpaperInk, grime }: Look): THREE.Texture {
  // Stains need a big tile, or the repeat is obvious.
  const tiles = grime ? 4 : 1;
  const unit = 256;
  return draw(unit * tiles, (g) => {
    g.fillStyle = css(base);
    g.fillRect(0, 0, unit * tiles, unit * tiles);
    g.strokeStyle = css(wallpaperInk);
    // Top to bottom, so each row covers the bottom half of the fans above it.
    for (let row = 0; row <= tiles * 4 + 2; row++) {
      for (let col = -1; col <= tiles * 2 + 1; col++) {
        const x = (col + (row % 2) / 2) * (unit / 2);
        const y = row * (unit / 4);
        g.fillStyle = css(base);
        g.beginPath();
        g.arc(x, y, unit / 4, 0, Math.PI * 2);
        g.fill();
        for (const [r, width] of [[0.97, 4], [0.7, 2], [0.4, 2]] as const) {
          g.lineWidth = width;
          g.globalAlpha = 0.75;
          g.beginPath();
          g.arc(x, y, (unit / 4) * r, 0, Math.PI * 2);
          g.stroke();
        }
      }
    }
    g.globalAlpha = 1;
    stain(g, unit * tiles, grime);
  });
}

/** A runner with stepped diamonds and a border down each side. */
export function carpet({ carpet: base, carpetInk, grime }: Look): THREE.Texture {
  const size = 512;
  return draw(size, (g) => {
    g.fillStyle = css(base);
    g.fillRect(0, 0, size, size);
    g.strokeStyle = g.fillStyle = css(carpetInk);
    g.globalAlpha = 0.8;
    for (const x of [18, 40]) {
      const width = x === 18 ? 12 : 4;
      g.fillRect(x, 0, width, size);
      g.fillRect(size - x - width, 0, width, size);
    }
    g.lineWidth = 7;
    for (const r of [180, 130, 80, 34]) {
      g.beginPath();
      g.moveTo(size / 2, size / 2 - r * 1.35);
      g.lineTo(size / 2 + r, size / 2);
      g.lineTo(size / 2, size / 2 + r * 1.35);
      g.lineTo(size / 2 - r, size / 2);
      g.closePath();
      g.stroke();
    }
    g.globalAlpha = 1;
    stain(g, size, grime);
  });
}

export function checkers({ marble, grime }: Look): THREE.Texture {
  return draw(256, (g) => {
    for (let i = 0; i < 4; i++) {
      g.fillStyle = css(marble[(i + (i >> 1)) % 2]!);
      g.fillRect((i % 2) * 128, (i >> 1) * 128, 128, 128);
    }
    stain(g, 256, grime);
  });
}

/** The face of the floor dial: low floors on the left, high on the right. */
export function dialFace(floors: string[], { brass }: Look): THREE.Texture {
  const size = 512;
  const texture = draw(size, (g) => {
    g.fillStyle = '#17120f';
    g.fillRect(0, 0, size, size);
    const [cx, cy] = [size / 2, size * 0.95];
    g.strokeStyle = g.fillStyle = css(brass);
    g.lineWidth = 3;
    g.globalAlpha = 0.35;
    for (let i = 1; i < 24; i++) {
      const a = Math.PI * (1 + i / 24);
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * 40, cy + Math.sin(a) * 74);
      g.lineTo(cx + Math.cos(a) * 130, cy + Math.sin(a) * 240);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.font = `bold ${floors.length > 12 ? 58 : 74}px Georgia, serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    floors.forEach((name, i) => {
      const a = dialAngle(floors.length === 1 ? 0.5 : i / (floors.length - 1));
      // The canvas is square but the dial is twice as wide as tall.
      g.save();
      g.translate(cx - Math.cos(a) * 200, cy - Math.sin(a) * 385);
      g.scale(0.5, 1);
      g.fillText(name, 0, 0);
      g.restore();
    });
  });
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}

/** Where on the half circle a position from 0 (lowest) to 1 (highest) falls, clockwise from the left. */
export function dialAngle(position: number): number {
  return Math.PI * (0.09 + 0.82 * position);
}

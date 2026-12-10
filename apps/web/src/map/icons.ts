/**
 * Los símbolos de los fixes (N-05), dibujados en un canvas con los colores del tema: triángulo
 * para el waypoint, hexágono para el VOR, círculo con punto para el NDB y cuadrado para el punto
 * DME, como en las cartas. MapLibre los pide con `styleimagemissing` cuando una capa los usa; al
 * cambiar de tema el estilo se recarga entero y los vuelve a pedir con los colores nuevos.
 */

import type { MapPalette } from './style.js';

/** Se dibujan al doble y se declaran con pixelRatio 2: nítidos en pantallas de alta densidad. */
export const ICON_PIXEL_RATIO = 2;
const SIZE = 14;

type Ctx = CanvasRenderingContext2D;

function polygon(ctx: Ctx, sides: number, radius: number, rotation: number) {
  ctx.beginPath();
  for (let k = 0; k < sides; k++) {
    const a = rotation + (k * 2 * Math.PI) / sides;
    const x = SIZE / 2 + radius * Math.cos(a);
    const y = SIZE / 2 + radius * Math.sin(a);
    if (k === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
}

const SHAPES: Record<string, (ctx: Ctx) => void> = {
  WAYPOINT: (ctx) => polygon(ctx, 3, 5.5, -Math.PI / 2),
  VOR: (ctx) => polygon(ctx, 6, 5.5, 0),
  DME_FIX: (ctx) => {
    ctx.beginPath();
    ctx.rect(2.5, 2.5, SIZE - 5, SIZE - 5);
  },
  NDB: (ctx) => {
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, 5, 0, 2 * Math.PI);
  },
};

/** La imagen del icono `fix-<TIPO>-<tma|enr>`, o null si el id no es de un fix. */
export function drawFixIcon(id: string, palette: MapPalette): ImageData | null {
  const match = /^fix-([A-Z_]+)-(tma|enr)$/.exec(id);
  const shape = match ? SHAPES[match[1]!] : undefined;
  if (!match || shape === undefined) return null;

  const canvas = document.createElement('canvas');
  canvas.width = SIZE * ICON_PIXEL_RATIO;
  canvas.height = SIZE * ICON_PIXEL_RATIO;
  const ctx = canvas.getContext('2d');
  if (ctx === null) return null;
  ctx.scale(ICON_PIXEL_RATIO, ICON_PIXEL_RATIO);

  const color = match[2] === 'tma' ? palette.accent : palette.textMuted;
  shape(ctx);
  ctx.fillStyle = palette.land;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = color;
  ctx.stroke();
  if (match[1] === 'VOR' || match[1] === 'NDB') {
    ctx.beginPath();
    ctx.arc(SIZE / 2, SIZE / 2, 1.3, 0, 2 * Math.PI);
    ctx.fillStyle = color;
    ctx.fill();
  }
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

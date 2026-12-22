export type PhotoPresetId =
  | 'original'
  | 'cartoon'
  | 'cinematic'
  | 'anime'
  | 'cyberpunk'
  | 'golden'
  | 'noir'
  | 'oil'
  | 'hdr'
  | 'vintage';

export interface PhotoAdjustments {
  brightness: number; // -50..50
  contrast: number; // -50..50
  saturation: number; // -100..100
  warmth: number; // -50..50
  vignette: number; // 0..100
  softGlow: number; // 0..100
  edgeInk: number; // 0..100
  posterize: number; // 0..100 (0 = off)
  rotateDeg: 0 | 90 | 180 | 270;
  flipH: boolean;
}

export interface PhotoPresetOption {
  id: PhotoPresetId;
  label: string;
  tagline: string;
  adjustments: Partial<PhotoAdjustments>;
}

export const DEFAULT_PHOTO_ADJUSTMENTS: PhotoAdjustments = {
  brightness: 0,
  contrast: 0,
  saturation: 0,
  warmth: 0,
  vignette: 0,
  softGlow: 0,
  edgeInk: 0,
  posterize: 0,
  rotateDeg: 0,
  flipH: false,
};

export const PHOTO_PRESETS: PhotoPresetOption[] = [
  { id: 'original', label: 'Original', tagline: 'Unedited', adjustments: { ...DEFAULT_PHOTO_ADJUSTMENTS } },
  {
    id: 'cartoon',
    label: 'Cartoon',
    tagline: 'Bold comic ink',
    adjustments: { brightness: 6, contrast: 18, saturation: 42, warmth: 4, edgeInk: 72, posterize: 78, vignette: 10, softGlow: 0 },
  },
  {
    id: 'cinematic',
    label: 'Cinematic Portrait',
    tagline: 'Teal & orange film',
    adjustments: { brightness: -2, contrast: 22, saturation: 8, warmth: 12, vignette: 58, softGlow: 16, edgeInk: 0, posterize: 0 },
  },
  {
    id: 'anime',
    label: 'Anime Glow',
    tagline: 'Cel-shaded light',
    adjustments: { brightness: 10, contrast: 14, saturation: 48, warmth: 8, edgeInk: 38, posterize: 45, softGlow: 28, vignette: 12 },
  },
  {
    id: 'cyberpunk',
    label: 'Cyberpunk',
    tagline: 'Neon night grade',
    adjustments: { brightness: -4, contrast: 30, saturation: 55, warmth: -26, vignette: 52, softGlow: 24, edgeInk: 18, posterize: 0 },
  },
  {
    id: 'golden',
    label: 'Golden Hour',
    tagline: 'Warm sunset light',
    adjustments: { brightness: 8, contrast: 10, saturation: 22, warmth: 36, vignette: 26, softGlow: 30, edgeInk: 0, posterize: 0 },
  },
  {
    id: 'noir',
    label: 'Studio Noir',
    tagline: 'Classic B&W',
    adjustments: { brightness: 0, contrast: 34, saturation: -100, warmth: 0, vignette: 64, softGlow: 8, edgeInk: 0, posterize: 0 },
  },
  {
    id: 'oil',
    label: 'Oil Painting',
    tagline: 'Rich brush tones',
    adjustments: { brightness: 4, contrast: 16, saturation: 28, warmth: 14, posterize: 62, softGlow: 20, edgeInk: 22, vignette: 20 },
  },
  {
    id: 'hdr',
    label: 'HDR Vivid',
    tagline: 'Ultra clarity',
    adjustments: { brightness: 6, contrast: 28, saturation: 36, warmth: 6, vignette: 18, softGlow: 6, edgeInk: 14, posterize: 0 },
  },
  {
    id: 'vintage',
    label: 'Vintage 90s',
    tagline: 'Matte film tint',
    adjustments: { brightness: 4, contrast: -8, saturation: -24, warmth: 20, vignette: 40, softGlow: 14, edgeInk: 0, posterize: 0 },
  },
];

function clampByte(n: number): number {
  return n < 0 ? 0 : n > 255 ? 255 : Math.round(n);
}

export function renderEditedPhotoCanvas(
  img: HTMLImageElement,
  preset: PhotoPresetId,
  adj: PhotoAdjustments,
  maxDimension = 1280
): HTMLCanvasElement {
  const rotated = adj.rotateDeg === 90 || adj.rotateDeg === 270;
  const srcW = rotated ? img.naturalHeight || img.height : img.naturalWidth || img.width;
  const srcH = rotated ? img.naturalWidth || img.width : img.naturalHeight || img.height;
  const scale = Math.min(1, maxDimension / Math.max(1, srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  ctx.save();
  ctx.translate(w / 2, h / 2);
  ctx.rotate((adj.rotateDeg * Math.PI) / 180);
  if (adj.flipH) ctx.scale(-1, 1);
  const drawW = rotated ? h : w;
  const drawH = rotated ? w : h;
  ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
  ctx.restore();

  const imgData = ctx.getImageData(0, 0, w, h);
  const data = imgData.data;

  // Snapshot luminance map for comic/cartoon ink outline detection
  let luma: Uint8Array | null = null;
  if (adj.edgeInk > 0) {
    luma = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      luma[p] = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
    }
  }

  const brightOffset = adj.brightness * 1.9;
  const contrastFactor = (259 * (adj.contrast * 1.8 + 255)) / (255 * (259 - adj.contrast * 1.8));
  const satFactor = 1 + adj.saturation / 100;
  const posterLevels = adj.posterize > 0 ? Math.max(4, Math.round(14 - (adj.posterize / 100) * 9)) : 0;
  const edgeThreshold = Math.max(16, 62 - (adj.edgeInk / 100) * 42);
  const edgeStrength = adj.edgeInk / 100;

  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = y * w + x;
      const i = p * 4;
      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      // Brightness & Contrast
      r = contrastFactor * (r + brightOffset - 128) + 128;
      g = contrastFactor * (g + brightOffset - 128) + 128;
      b = contrastFactor * (b + brightOffset - 128) + 128;

      // Preset-specific split toning for authentic cinema looks
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (preset === 'cinematic') {
        if (lum < 120) {
          r -= 10;
          g += 4;
          b += 16;
        } else {
          r += 16;
          g += 6;
          b -= 10;
        }
      } else if (preset === 'cyberpunk') {
        if (lum < 128) {
          r -= 6;
          g += 10;
          b += 28;
        } else {
          r += 32;
          g -= 8;
          b += 20;
        }
      } else if (preset === 'vintage') {
        r = r * 0.94 + 16;
        g = g * 0.92 + 12;
        b = b * 0.8 + 18;
      }

      // Warmth
      r += adj.warmth * 0.9;
      b -= adj.warmth * 0.8;

      // Saturation
      const avg = 0.299 * r + 0.587 * g + 0.114 * b;
      r = avg + (r - avg) * satFactor;
      g = avg + (g - avg) * satFactor;
      b = avg + (b - avg) * satFactor;

      // Cartoon / Oil quantization
      if (posterLevels > 0) {
        const step = 255 / posterLevels;
        r = Math.round(r / step) * step;
        g = Math.round(g / step) * step;
        b = Math.round(b / step) * step;
      }

      // Ink edge overlay (Cartoon / Anime / Oil)
      if (luma && x > 0 && x < w - 1 && y > 0 && y < h - 1) {
        const gx = Math.abs(luma[p + 1] - luma[p - 1]);
        const gy = Math.abs(luma[p + w] - luma[p - w]);
        const grad = gx + gy;
        if (grad > edgeThreshold) {
          const dark = Math.max(0.08, 1 - Math.min(1, ((grad - edgeThreshold) / 70) * edgeStrength));
          r *= dark;
          g *= dark;
          b *= dark;
        }
      }

      data[i] = clampByte(r);
      data[i + 1] = clampByte(g);
      data[i + 2] = clampByte(b);
    }
  }

  ctx.putImageData(imgData, 0, 0);

  // Soft bloom/glow pass (Golden Hour / Anime / Cinematic)
  if (adj.softGlow > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    ctx.globalAlpha = Math.min(0.45, (adj.softGlow / 100) * 0.35);
    ctx.filter = 'blur(8px)';
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
  }

  // Cinematic radial vignette
  if (adj.vignette > 0) {
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.28,
      w / 2,
      h / 2,
      Math.max(w, h) * 0.72
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.85, (adj.vignette / 100) * 0.78)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  }

  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, mimeType = 'image/png', quality = 0.92): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('Could not export edited image.'));
      },
      mimeType,
      quality
    );
  });
}

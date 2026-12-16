import type { CampaignImageRatio } from '../api/adminApi';

const EXPORT_SIZES: Record<CampaignImageRatio, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
};

export type CampaignAdLayoutMode = 'hero' | 'showcase';
export type CampaignAdPhotoFit = 'cover' | 'contain';
export type CampaignAdPhotoEnhance = 'enhanced' | 'natural';
export type CampaignAdCutoutMode = 'cutout' | 'framed';

interface CampaignAdProductPhoto {
  url: string;
  name: string;
}

interface CampaignAdArtworkInput {
  imageUrl: string;
  productPhotos: CampaignAdProductPhoto[];
  aspectRatio: CampaignImageRatio;
  kicker?: string;
  headline: string;
  description: string;
  callToAction: string;
  couponBadge?: string | null;
  layoutMode?: CampaignAdLayoutMode;
  photoFit?: CampaignAdPhotoFit;
  photoEnhance?: CampaignAdPhotoEnhance;
  cutoutMode?: CampaignAdCutoutMode;
}

interface TrimMetrics {
  x: number;
  y: number;
  width: number;
  height: number;
  hasTransparency: boolean;
}

function inspectAlphaBounds(image: ImageBitmap): TrimMetrics {
  const sampleMax = 512;
  const scale = Math.min(1, sampleMax / Math.max(image.width, image.height));
  const sw = Math.max(1, Math.round(image.width * scale));
  const sh = Math.max(1, Math.round(image.height * scale));
  const probe = document.createElement('canvas');
  probe.width = sw;
  probe.height = sh;
  const ctx = probe.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return { x: 0, y: 0, width: image.width, height: image.height, hasTransparency: false };
  }
  ctx.drawImage(image, 0, 0, sw, sh);
  const data = ctx.getImageData(0, 0, sw, sh).data;

  let minX = sw;
  let minY = sh;
  let maxX = -1;
  let maxY = -1;
  let transparentCount = 0;

  for (let py = 0; py < sh; py += 1) {
    for (let px = 0; px < sw; px += 1) {
      const alpha = data[(py * sw + px) * 4 + 3];
      if (alpha < 235) {
        transparentCount += 1;
      }
      if (alpha > 16) {
        if (px < minX) minX = px;
        if (px > maxX) maxX = px;
        if (py < minY) minY = py;
        if (py > maxY) maxY = py;
      }
    }
  }

  const hasTransparency = transparentCount > sw * sh * 0.04;
  if (!hasTransparency || maxX <= minX || maxY <= minY) {
    return { x: 0, y: 0, width: image.width, height: image.height, hasTransparency: false };
  }

  const inv = 1 / scale;
  const pad = 4;
  const x = Math.max(0, Math.floor(minX * inv) - pad);
  const y = Math.max(0, Math.floor(minY * inv) - pad);
  const right = Math.min(image.width, Math.ceil((maxX + 1) * inv) + pad);
  const bottom = Math.min(image.height, Math.ceil((maxY + 1) * inv) + pad);
  return {
    x,
    y,
    width: Math.max(1, right - x),
    height: Math.max(1, bottom - y),
    hasTransparency: true,
  };
}

export async function prepareTrimmedCutoutPreview(
  url: string,
  signal?: AbortSignal
): Promise<{ objectUrl: string; hasTransparency: boolean }> {
  const response = await fetch(url, { credentials: 'same-origin', signal });
  if (!response.ok) throw new Error('No pudimos recortar la foto del producto.');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('Respuesta de recorte inválida.');
  const bitmap = await createImageBitmap(blob);
  try {
    const bounds = inspectAlphaBounds(bitmap);
    if (!bounds.hasTransparency) {
      return { objectUrl: URL.createObjectURL(blob), hasTransparency: false };
    }
    const out = document.createElement('canvas');
    out.width = bounds.width;
    out.height = bounds.height;
    const ctx = out.getContext('2d');
    if (!ctx) {
      return { objectUrl: URL.createObjectURL(blob), hasTransparency: true };
    }
    ctx.drawImage(
      bitmap,
      bounds.x,
      bounds.y,
      bounds.width,
      bounds.height,
      0,
      0,
      bounds.width,
      bounds.height
    );
    const trimmedBlob = await new Promise<Blob>((resolve, reject) => {
      out.toBlob((res) => (res ? resolve(res) : reject(new Error('Error al recortar'))), 'image/png');
    });
    return { objectUrl: URL.createObjectURL(trimmedBlob), hasTransparency: true };
  } finally {
    bitmap.close();
  }
}

async function loadBitmap(url: string): Promise<ImageBitmap> {
  const response = await fetch(url, { credentials: 'same-origin' });
  if (!response.ok) throw new Error('No pudimos cargar la imagen para componer el anuncio.');
  const blob = await response.blob();
  if (!blob.type.startsWith('image/')) throw new Error('La referencia no es una imagen válida.');
  return createImageBitmap(blob);
}

function drawWrappedText(
  context: CanvasRenderingContext2D,
  value: string,
  x: number,
  y: number,
  maxWidth: number,
  lineHeight: number,
  maxLines: number
) {
  const words = value.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const lines: string[] = [];
  let line = '';
  let truncated = false;

  for (const word of words) {
    const candidate = line ? line + ' ' + word : word;
    if (line && context.measureText(candidate).width > maxWidth) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) {
        truncated = true;
        break;
      }
    } else {
      line = candidate;
    }
  }

  if (line && lines.length < maxLines) lines.push(line);
  if (truncated && lines.length) {
    let last = lines[lines.length - 1];
    while (last && context.measureText(last + '…').width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[lines.length - 1] = last + '…';
  }

  lines.forEach((text, index) => context.fillText(text, x, y + index * lineHeight, maxWidth));
  return lines.length * lineHeight;
}

function roundedRect(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number
) {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.lineTo(x + width - radius, y);
  context.arcTo(x + width, y, x + width, y + radius, radius);
  context.lineTo(x + width, y + height - radius);
  context.arcTo(x + width, y + height, x + width - radius, y + height, radius);
  context.lineTo(x + radius, y + height);
  context.arcTo(x, y + height, x, y + height - radius, radius);
  context.lineTo(x, y + radius);
  context.arcTo(x, y, x + radius, y, radius);
  context.closePath();
}

function drawFittedImage(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
  fit: CampaignAdPhotoFit,
  padding: number
) {
  if (fit === 'cover') {
    const coverRatio = Math.max(width / image.width, height / image.height);
    const srcW = width / coverRatio;
    const srcH = height / coverRatio;
    const srcX = (image.width - srcW) / 2;
    const srcY = (image.height - srcH) / 2;
    context.drawImage(image, srcX, srcY, srcW, srcH, x, y, width, height);
    return;
  }

  const availableWidth = Math.max(1, width - padding * 2);
  const availableHeight = Math.max(1, height - padding * 2);
  const ratio = Math.min(availableWidth / image.width, availableHeight / image.height);
  const drawWidth = image.width * ratio;
  const drawHeight = image.height * ratio;
  context.drawImage(
    image,
    x + (width - drawWidth) / 2,
    y + (height - drawHeight) / 2,
    drawWidth,
    drawHeight
  );
}

function drawFramedPhoto(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
  scale: number,
  fit: CampaignAdPhotoFit,
  accentBorder = false,
  photoEnhance: CampaignAdPhotoEnhance = 'enhanced'
) {
  context.save();
  context.shadowColor = 'rgba(0, 0, 0, 0.62)';
  context.shadowBlur = 38 * scale;
  context.shadowOffsetY = 16 * scale;
  roundedRect(context, x, y, width, height, radius);
  context.fillStyle = '#18181c';
  context.fill();
  context.restore();

  context.save();
  roundedRect(context, x, y, width, height, radius);
  context.clip();
  if (photoEnhance === 'enhanced') {
    context.filter = 'brightness(1.1) contrast(1.08) saturate(1.1)';
  }
  drawFittedImage(context, image, x, y, width, height, fit, 14 * scale);
  context.filter = 'none';

  // Degradado suave inferior para fundir fotos de taller oscuras con el bloque tipográfico
  const innerShade = context.createLinearGradient(0, y + height * 0.68, 0, y + height);
  innerShade.addColorStop(0, 'rgba(22, 22, 24, 0)');
  innerShade.addColorStop(1, 'rgba(22, 22, 24, 0.36)');
  context.fillStyle = innerShade;
  context.fillRect(x, y + height * 0.68, width, height * 0.32);
  context.restore();

  context.strokeStyle = accentBorder
    ? 'rgba(255, 106, 31, 0.45)'
    : 'rgba(255, 255, 255, 0.24)';
  context.lineWidth = (accentBorder ? 2.2 : 1.8) * scale;
  roundedRect(context, x, y, width, height, radius);
  context.stroke();
}

function drawCutoutHero(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  stageX: number,
  stageY: number,
  stageWidth: number,
  stageHeight: number,
  scale: number,
  photoEnhance: CampaignAdPhotoEnhance
): boolean {
  const bounds = inspectAlphaBounds(image);
  if (!bounds.hasTransparency) return false;

  const padX = 16 * scale;
  const padTop = 10 * scale;
  const padBottom = 26 * scale;
  const maxW = Math.max(1, stageWidth - padX * 2);
  const maxH = Math.max(1, stageHeight - padTop - padBottom);
  const ratio = Math.min(maxW / bounds.width, maxH / bounds.height);
  const drawW = bounds.width * ratio;
  const drawH = bounds.height * ratio;
  const drawX = stageX + (stageWidth - drawW) / 2;
  const drawY = stageY + padTop + (maxH - drawH) * 0.58;

  // Sombra de contacto realista sobre la superficie del taller/estudio
  const shadowCx = drawX + drawW / 2;
  const shadowCy = drawY + drawH - 4 * scale;
  const shadowRx = Math.max(drawW * 0.44, 90 * scale);
  const shadowRy = Math.max(20 * scale, drawH * 0.085);
  context.save();
  context.translate(shadowCx, shadowCy);
  context.scale(1, shadowRy / shadowRx);
  const groundShadow = context.createRadialGradient(0, 0, shadowRx * 0.08, 0, 0, shadowRx);
  groundShadow.addColorStop(0, 'rgba(0, 0, 0, 0.78)');
  groundShadow.addColorStop(0.55, 'rgba(0, 0, 0, 0.36)');
  groundShadow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  context.fillStyle = groundShadow;
  context.beginPath();
  context.arc(0, 0, shadowRx, 0, Math.PI * 2);
  context.fill();
  context.restore();

  // Producto 3D real recortado sin marco ni fondo sobrante
  context.save();
  context.shadowColor = 'rgba(0, 0, 0, 0.68)';
  context.shadowBlur = 34 * scale;
  context.shadowOffsetY = 16 * scale;
  if (photoEnhance === 'enhanced') {
    context.filter = 'brightness(1.09) contrast(1.07) saturate(1.1)';
  }
  context.drawImage(
    image,
    bounds.x,
    bounds.y,
    bounds.width,
    bounds.height,
    drawX,
    drawY,
    drawW,
    drawH
  );
  context.filter = 'none';
  context.restore();
  return true;
}

function drawProductShowcase(
  context: CanvasRenderingContext2D,
  images: ImageBitmap[],
  width: number,
  height: number,
  aspectRatio: CampaignImageRatio,
  scale: number,
  layoutMode: CampaignAdLayoutMode,
  photoFit: CampaignAdPhotoFit,
  photoEnhance: CampaignAdPhotoEnhance,
  cutoutMode: CampaignAdCutoutMode
) {
  if (!images.length) return;

  const sideMargin = (aspectRatio === '1:1' ? 80 : 72) * scale;
  const topY = (aspectRatio === '9:16' ? 210 : aspectRatio === '1:1' ? 150 : 174) * scale;
  const bottomReserve = (aspectRatio === '9:16' ? 540 : aspectRatio === '1:1' ? 404 : 452) * scale;
  const stageWidth = width - sideMargin * 2;
  const stageHeight = Math.max(220 * scale, height - topY - bottomReserve);

  // Halo cálido detrás de la pieza protagonista para despegarla del fondo oscuro
  const cx = width / 2;
  const cy = topY + stageHeight * 0.5;
  const glow = context.createRadialGradient(cx, cy, 30 * scale, cx, cy, stageWidth * 0.62);
  glow.addColorStop(0, 'rgba(255, 106, 31, 0.26)');
  glow.addColorStop(0.55, 'rgba(255, 106, 31, 0.08)');
  glow.addColorStop(1, 'rgba(255, 106, 31, 0)');
  context.fillStyle = glow;
  context.fillRect(0, Math.max(0, topY - 60 * scale), width, stageHeight + 120 * scale);

  const detailImages = layoutMode === 'showcase' ? images.slice(1, 3) : [];
  const heroHeight = detailImages.length > 0 ? stageHeight * 0.88 : stageHeight;

  const renderedAsCutout =
    cutoutMode === 'cutout' &&
    drawCutoutHero(context, images[0], sideMargin, topY, stageWidth, heroHeight, scale, photoEnhance);

  if (!renderedAsCutout) {
    drawFramedPhoto(
      context,
      images[0],
      sideMargin,
      topY,
      stageWidth,
      heroHeight,
      24 * scale,
      scale,
      photoFit,
      true,
      photoEnhance
    );
  }

  if (detailImages.length > 0) {
    const thumbW = (aspectRatio === '1:1' ? 168 : 188) * scale;
    const thumbH = (aspectRatio === '1:1' ? 118 : 132) * scale;
    const gap = 14 * scale;
    const totalW = detailImages.length * thumbW + (detailImages.length - 1) * gap;
    const startX = sideMargin + stageWidth - totalW - 18 * scale;
    const thumbY = topY + heroHeight - thumbH * 0.62;

    detailImages.forEach((thumb, idx) => {
      drawFramedPhoto(
        context,
        thumb,
        startX + idx * (thumbW + gap),
        thumbY,
        thumbW,
        thumbH,
        16 * scale,
        scale,
        'cover',
        false,
        photoEnhance
      );
    });
  }
}

export async function composeCampaignAdPng(input: CampaignAdArtworkInput) {
  const { width, height } = EXPORT_SIZES[input.aspectRatio];
  const productPhotos = input.productPhotos.slice(0, 3);
  if (!productPhotos.length) {
    throw new Error('Elegí una foto aprobada del producto para componer el anuncio.');
  }
  const layoutMode: CampaignAdLayoutMode = input.layoutMode || 'hero';
  const photoFit: CampaignAdPhotoFit = input.photoFit || 'cover';
  const photoEnhance: CampaignAdPhotoEnhance = input.photoEnhance || 'enhanced';
  const cutoutMode: CampaignAdCutoutMode = input.cutoutMode || 'cutout';

  const [image, logo, ...productImages] = await Promise.all([
    loadBitmap(input.imageUrl),
    loadBitmap('/brand/vertice-isotipo-v-flat.png'),
    ...productPhotos.map((photo) => loadBitmap(photo.url)),
  ]);

  try {
    await document.fonts?.load('700 64px "Chakra Petch"');
    await document.fonts?.load('500 28px Inter');

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('El navegador no pudo preparar el anuncio.');

    const scale = width / 1080;
    const padding = 68 * scale;
    const cover = Math.max(width / image.width, height / image.height);
    const cropWidth = width / cover;
    const cropHeight = height / cover;
    context.drawImage(
      image,
      (image.width - cropWidth) / 2,
      (image.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      0,
      0,
      width,
      height
    );

    const topShade = context.createLinearGradient(0, 0, 0, height * 0.24);
    topShade.addColorStop(0, 'rgba(16, 16, 18, 0.82)');
    topShade.addColorStop(1, 'rgba(16, 16, 18, 0)');
    context.fillStyle = topShade;
    context.fillRect(0, 0, width, height * 0.24);

    const bottomShade = context.createLinearGradient(0, height * 0.48, 0, height);
    bottomShade.addColorStop(0, 'rgba(16, 16, 18, 0)');
    bottomShade.addColorStop(0.35, 'rgba(16, 16, 18, 0.72)');
    bottomShade.addColorStop(1, 'rgba(16, 16, 18, 0.98)');
    context.fillStyle = bottomShade;
    context.fillRect(0, height * 0.48, width, height * 0.52);

    const logoSize = 68 * scale;
    context.drawImage(logo, padding, 52 * scale, logoSize, logoSize);
    context.fillStyle = '#ffffff';
    context.font = '700 ' + Math.round(31 * scale) + 'px "Chakra Petch", Inter, sans-serif';
    context.textBaseline = 'middle';
    context.fillText('Vértice CR', padding + logoSize + 16 * scale, 86 * scale);

    if (input.couponBadge && input.couponBadge.trim()) {
      const badgeText = input.couponBadge.trim().toUpperCase();
      context.font = '700 ' + Math.round(19 * scale) + 'px Inter, sans-serif';
      const badgeTextW = context.measureText(badgeText).width;
      const badgeH = 46 * scale;
      const badgeW = Math.min(width * 0.5, badgeTextW + 36 * scale);
      const badgeX = width - padding - badgeW;
      const badgeY = 63 * scale;
      roundedRect(context, badgeX, badgeY, badgeW, badgeH, 999);
      context.fillStyle = 'rgba(22, 22, 24, 0.92)';
      context.fill();
      context.strokeStyle = '#ff6a1f';
      context.lineWidth = 2 * scale;
      context.stroke();
      context.fillStyle = '#ffffff';
      context.textBaseline = 'middle';
      context.fillText(badgeText, badgeX + 18 * scale, badgeY + badgeH / 2, badgeW - 36 * scale);
    }

    drawProductShowcase(
      context,
      productImages,
      width,
      height,
      input.aspectRatio,
      scale,
      layoutMode,
      photoFit,
      photoEnhance,
      cutoutMode
    );

    const textBlockTop =
      height -
      (input.aspectRatio === '9:16' ? 452 : input.aspectRatio === '1:1' ? 364 : 398) * scale;

    // Acento naranja vertical junto al subtítulo superior
    context.fillStyle = '#ff6a1f';
    roundedRect(context, padding, textBlockTop - 16 * scale, 28 * scale, 4 * scale, 2 * scale);
    context.fill();

    const kickerText = (input.kicker || 'TALLER DE IMPRESIÓN 3D · COSTA RICA').trim().toUpperCase();
    context.textBaseline = 'alphabetic';
    context.fillStyle = '#ff6a1f';
    context.font = '700 ' + Math.round(18 * scale) + 'px Inter, sans-serif';
    context.fillText(kickerText, padding + 38 * scale, textBlockTop - 8 * scale, width - padding * 2 - 40 * scale);

    const titleFontSize = Math.round((input.aspectRatio === '1:1' ? 52 : 58) * scale);
    const titleLineHeight = Math.round((input.aspectRatio === '1:1' ? 60 : 66) * scale);
    context.fillStyle = '#ffffff';
    context.font = '700 ' + titleFontSize + 'px "Chakra Petch", Inter, sans-serif';
    const titleHeight = drawWrappedText(
      context,
      input.headline.trim() || 'Vértice CR',
      padding,
      textBlockTop + 50 * scale,
      width - padding * 2,
      titleLineHeight,
      2
    );

    const descriptionFontSize = Math.round(24 * scale);
    context.font = '500 ' + descriptionFontSize + 'px Inter, sans-serif';
    context.fillStyle = 'rgba(244, 244, 246, 0.9)';
    const descriptionY = textBlockTop + 50 * scale + titleHeight + 10 * scale;
    const descriptionHeight = input.description.trim()
      ? drawWrappedText(
          context,
          input.description.trim(),
          padding,
          descriptionY,
          width - padding * 2,
          33 * scale,
          2
        )
      : 0;

    const buttonY = descriptionY + descriptionHeight + 22 * scale;
    context.font = '700 ' + Math.round(22 * scale) + 'px Inter, sans-serif';
    const buttonTextWidth = context.measureText(input.callToAction).width;
    const buttonHeight = 62 * scale;
    const buttonWidth = Math.min(width - padding * 2, buttonTextWidth + 84 * scale);

    context.save();
    context.shadowColor = 'rgba(255, 106, 31, 0.35)';
    context.shadowBlur = 22 * scale;
    context.shadowOffsetY = 6 * scale;
    context.fillStyle = '#ff6a1f';
    roundedRect(context, padding, buttonY, buttonWidth, buttonHeight, 14 * scale);
    context.fill();
    context.restore();

    context.fillStyle = '#ffffff';
    context.textBaseline = 'middle';
    context.fillText(input.callToAction, padding + 26 * scale, buttonY + buttonHeight / 2);
    const arrowX = padding + buttonWidth - 28 * scale;
    context.strokeStyle = '#ffffff';
    context.lineWidth = 3 * scale;
    context.beginPath();
    context.moveTo(arrowX - 7 * scale, buttonY + buttonHeight / 2);
    context.lineTo(arrowX + 2 * scale, buttonY + buttonHeight / 2);
    context.lineTo(arrowX - 3 * scale, buttonY + buttonHeight / 2 - 5 * scale);
    context.moveTo(arrowX + 2 * scale, buttonY + buttonHeight / 2);
    context.lineTo(arrowX - 3 * scale, buttonY + buttonHeight / 2 + 5 * scale);
    context.stroke();

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error('No pudimos exportar el anuncio en PNG.'));
      }, 'image/png');
    });
    return { blob, width, height };
  } finally {
    image.close();
    logo.close();
    productImages.forEach((productImage) => productImage.close());
  }
}

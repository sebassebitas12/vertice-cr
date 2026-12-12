import type { CampaignImageRatio } from '../api/adminApi';

const EXPORT_SIZES: Record<CampaignImageRatio, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
};

interface CampaignAdArtworkInput {
  backgroundUrl: string;
  aspectRatio: CampaignImageRatio;
  headline: string;
  description: string;
  callToAction: string;
  referenceImages: Array<{ url: string; name: string }>;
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
    while (last && context.measureText(last + '…').width > maxWidth) last = last.slice(0, -1).trimEnd();
    lines[lines.length - 1] = last + '…';
  }

  lines.forEach((text, index) => context.fillText(text, x, y + index * lineHeight, maxWidth));
  return lines.length * lineHeight;
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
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

function drawContainedPhoto(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
  scale: number
) {
  roundedRect(context, x, y, width, height, 14 * scale);
  context.fillStyle = '#f1efeb';
  context.fill();
  context.save();
  context.clip();
  const factor = Math.min(width / image.width, height / image.height);
  const drawnWidth = image.width * factor;
  const drawnHeight = image.height * factor;
  context.drawImage(image, x + (width - drawnWidth) / 2, y + (height - drawnHeight) / 2, drawnWidth, drawnHeight);
  context.restore();
}

function drawProductBoard(
  context: CanvasRenderingContext2D,
  photos: ImageBitmap[],
  width: number,
  height: number,
  scale: number,
  labelY: number
) {
  if (!photos.length) return;

  if (photos.length === 1) {
    const photo = photos[0];
    const top = Math.max(Math.round(144 * scale), Math.round(height * 0.075));
    const maxWidth = width * 0.94;
    const maxHeight = Math.max(1, Math.min(height * 0.58, labelY - top - 16 * scale));
    const factor = Math.min(maxWidth / photo.width, maxHeight / photo.height);
    const photoWidth = photo.width * factor;
    const photoHeight = photo.height * factor;
    const x = (width - photoWidth) / 2;
    const y = top + (maxHeight - photoHeight) / 2;

    context.save();
    context.shadowColor = 'rgba(0, 0, 0, 0.42)';
    context.shadowBlur = 34 * scale;
    context.shadowOffsetY = 16 * scale;
    drawContainedPhoto(context, photo, x, y, photoWidth, photoHeight, scale);
    context.restore();
    return;
  }

  const ratio = height / width;
  const top = Math.round(width * (ratio >= 1.6 ? 0.15 : 0.12));
  const horizontalInset = Math.round(width * 0.07);
  const x = horizontalInset;
  const boardWidth = width - horizontalInset * 2;
  const boardHeight = Math.max(
    220 * scale,
    Math.min(Math.round(height * 0.42), labelY - top - 24 * scale)
  );
  const inset = 14 * scale;
  const gap = 12 * scale;
  const innerWidth = boardWidth - inset * 2;
  const innerHeight = boardHeight - inset * 2;

  context.save();
  context.shadowColor = 'rgba(0, 0, 0, 0.32)';
  context.shadowBlur = 28 * scale;
  context.shadowOffsetY = 12 * scale;
  roundedRect(context, x, top, boardWidth, boardHeight, 24 * scale);
  context.fillStyle = 'rgba(30, 30, 34, 0.92)';
  context.fill();
  context.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  context.lineWidth = 1.5 * scale;
  context.stroke();
  context.restore();

  context.save();
  roundedRect(context, x, top, boardWidth, boardHeight, 24 * scale);
  context.clip();
  const heroWidth = (innerWidth - gap) * 0.62;
  const sideWidth = innerWidth - heroWidth - gap;
  drawContainedPhoto(context, photos[0], x + inset, top + inset, heroWidth, innerHeight, scale);
  const secondary = photos.slice(1, 3);
  const tileHeight = (innerHeight - (secondary.length > 1 ? gap : 0)) / secondary.length;
  secondary.forEach((photo, index) => {
    const photoY = top + inset + index * (tileHeight + gap);
    drawContainedPhoto(context, photo, x + inset + heroWidth + gap, photoY, sideWidth, tileHeight, scale);
  });
  context.restore();
}

export async function composeCampaignAdPng(input: CampaignAdArtworkInput) {
  const { width, height } = EXPORT_SIZES[input.aspectRatio];
  const [background, logo, ...referenceBitmaps] = await Promise.all([
    loadBitmap(input.backgroundUrl),
    loadBitmap('/brand/vertice-isotipo-v-flat.png'),
    ...input.referenceImages.map(({ url }) => loadBitmap(url)),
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
    const padding = 64 * scale;
    const cover = Math.max(width / background.width, height / background.height);
    const cropWidth = width / cover;
    const cropHeight = height / cover;
    context.drawImage(
      background,
      (background.width - cropWidth) / 2,
      (background.height - cropHeight) / 2,
      cropWidth,
      cropHeight,
      0,
      0,
      width,
      height
    );

    const topShade = context.createLinearGradient(0, 0, 0, height * 0.36);
    topShade.addColorStop(0, 'rgba(14, 14, 16, 0.76)');
    topShade.addColorStop(1, 'rgba(14, 14, 16, 0)');
    context.fillStyle = topShade;
    context.fillRect(0, 0, width, height * 0.36);

    const bottomShade = context.createLinearGradient(0, height * 0.42, 0, height);
    bottomShade.addColorStop(0, 'rgba(14, 14, 16, 0)');
    bottomShade.addColorStop(0.32, 'rgba(14, 14, 16, 0.58)');
    bottomShade.addColorStop(1, 'rgba(14, 14, 16, 0.97)');
    context.fillStyle = bottomShade;
    context.fillRect(0, height * 0.42, width, height * 0.58);

    const logoSize = 72 * scale;
    context.drawImage(logo, padding, 54 * scale, logoSize, logoSize);
    context.fillStyle = '#ffffff';
    context.font = '700 ' + Math.round(32 * scale) + 'px "Chakra Petch", Inter, sans-serif';
    context.textBaseline = 'middle';
    context.fillText('Vértice CR', padding + logoSize + 16 * scale, 90 * scale);

    const labelY = height - 400 * scale;
    drawProductBoard(context, referenceBitmaps, width, height, scale, labelY);
    context.textBaseline = 'alphabetic';
    context.fillStyle = '#ff6a1f';
    context.font = '700 ' + Math.round(19 * scale) + 'px Inter, sans-serif';
    context.fillText('IMPRESIÓN 3D A MEDIDA', padding, labelY);

    const titleFontSize = Math.round(60 * scale);
    const titleLineHeight = Math.round(68 * scale);
    context.fillStyle = '#ffffff';
    context.font = '700 ' + titleFontSize + 'px "Chakra Petch", Inter, sans-serif';
    const titleHeight = drawWrappedText(
      context,
      input.headline.trim() || 'Vértice CR',
      padding,
      labelY + 58 * scale,
      width - padding * 2,
      titleLineHeight,
      2
    );

    const descriptionFontSize = Math.round(24 * scale);
    context.font = '500 ' + descriptionFontSize + 'px Inter, sans-serif';
    context.fillStyle = 'rgba(255, 255, 255, 0.88)';
    const descriptionY = labelY + 58 * scale + titleHeight + 12 * scale;
    const descriptionHeight = drawWrappedText(
      context,
      input.description.trim(),
      padding,
      descriptionY,
      width - padding * 2,
      34 * scale,
      2
    );

    const buttonY = descriptionY + descriptionHeight + 24 * scale;
    context.font = '700 ' + Math.round(22 * scale) + 'px Inter, sans-serif';
    const buttonTextWidth = context.measureText(input.callToAction).width;
    const buttonHeight = 64 * scale;
    const buttonWidth = Math.min(width - padding * 2, buttonTextWidth + 48 * scale);
    context.fillStyle = '#ff6a1f';
    roundedRect(context, padding, buttonY, buttonWidth, buttonHeight, 14 * scale);
    context.fill();
    context.fillStyle = '#ffffff';
    context.textBaseline = 'middle';
    context.fillText(input.callToAction, padding + 22 * scale, buttonY + buttonHeight / 2);
    const arrowX = padding + buttonWidth - 24 * scale;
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
    background.close();
    logo.close();
    referenceBitmaps.forEach((image) => image.close());
  }
}

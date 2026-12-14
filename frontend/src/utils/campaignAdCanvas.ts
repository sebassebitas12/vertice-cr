import type { CampaignImageRatio } from '../api/adminApi';

const EXPORT_SIZES: Record<CampaignImageRatio, { width: number; height: number }> = {
  '1:1': { width: 1080, height: 1080 },
  '4:5': { width: 1080, height: 1350 },
  '9:16': { width: 1080, height: 1920 },
};

interface CampaignAdProductPhoto {
  url: string;
  name: string;
}

interface CampaignAdArtworkInput {
  imageUrl: string;
  productPhotos: CampaignAdProductPhoto[];
  aspectRatio: CampaignImageRatio;
  headline: string;
  description: string;
  callToAction: string;
  couponBadge?: string | null;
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

function drawContainedImage(
  context: CanvasRenderingContext2D,
  image: ImageBitmap,
  x: number,
  y: number,
  width: number,
  height: number,
  padding: number
) {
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

function drawProductGallery(
  context: CanvasRenderingContext2D,
  photos: CampaignAdProductPhoto[],
  images: ImageBitmap[],
  width: number,
  height: number,
  scale: number
) {
  if (!photos.length || !images.length) return;
  const x = 56 * scale;
  const y = 164 * scale;
  const galleryWidth = width - x * 2;
  const galleryBottom = height - 478 * scale;
  const galleryHeight = galleryBottom - y;
  const gap = 14 * scale;
  const thumbnailCount = Math.min(images.length - 1, 2);
  const thumbnailHeight = thumbnailCount ? Math.min(164 * scale, galleryHeight * 0.27) : 0;
  const heroHeight = galleryHeight - (thumbnailCount ? thumbnailHeight + gap : 0);
  if (heroHeight <= 40 * scale) return;

  const drawPhoto = (image: ImageBitmap, photoX: number, photoY: number, photoWidth: number, photoHeight: number) => {
    const radius = 16 * scale;
    context.save();
    context.shadowColor = 'rgba(0, 0, 0, 0.45)';
    context.shadowBlur = 26 * scale;
    context.shadowOffsetY = 10 * scale;
    roundedRect(context, photoX, photoY, photoWidth, photoHeight, radius);
    context.fillStyle = 'rgba(22, 22, 24, 0.48)';
    context.fill();
    context.restore();
    context.save();
    roundedRect(context, photoX, photoY, photoWidth, photoHeight, radius);
    context.clip();
    drawContainedImage(context, image, photoX, photoY, photoWidth, photoHeight, 10 * scale);
    context.restore();
    context.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    context.lineWidth = 1.5 * scale;
    roundedRect(context, photoX, photoY, photoWidth, photoHeight, radius);
    context.stroke();
  };

  drawPhoto(images[0], x, y, galleryWidth, heroHeight);

  const thumbnailY = y + heroHeight + gap;
  const thumbnailWidth = thumbnailCount
    ? (galleryWidth - gap * (thumbnailCount - 1)) / thumbnailCount
    : 0;
  images.slice(1, 3).forEach((image, index) => {
    drawPhoto(image, x + index * (thumbnailWidth + gap), thumbnailY, thumbnailWidth, thumbnailHeight);
  });
}

export async function composeCampaignAdPng(input: CampaignAdArtworkInput) {
  const { width, height } = EXPORT_SIZES[input.aspectRatio];
  const productPhotos = input.productPhotos.slice(0, 3);
  if (!productPhotos.length) throw new Error('Elegí una foto aprobada del producto para componer el anuncio.');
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
    const padding = 64 * scale;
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

    if (input.couponBadge && input.couponBadge.trim()) {
      const badgeText = input.couponBadge.trim().toUpperCase();
      context.font = '700 ' + Math.round(20 * scale) + 'px Inter, sans-serif';
      const badgeTextW = context.measureText(badgeText).width;
      const badgeH = 48 * scale;
      const badgeW = Math.min(width * 0.48, badgeTextW + 34 * scale);
      const badgeX = width - padding - badgeW;
      const badgeY = 66 * scale;
      roundedRect(context, badgeX, badgeY, badgeW, badgeH, 999);
      context.fillStyle = 'rgba(22, 22, 24, 0.88)';
      context.fill();
      context.strokeStyle = '#ff6a1f';
      context.lineWidth = 2 * scale;
      context.stroke();
      context.fillStyle = '#ffffff';
      context.textBaseline = 'middle';
      context.fillText(badgeText, badgeX + 17 * scale, badgeY + badgeH / 2, badgeW - 34 * scale);
    }

    drawProductGallery(context, productPhotos, productImages, width, height, scale);

    const labelY = height - 418 * scale;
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
    const buttonWidth = Math.min(width - padding * 2, buttonTextWidth + 82 * scale);
    context.fillStyle = '#ff6a1f';
    roundedRect(context, padding, buttonY, buttonWidth, buttonHeight, 14 * scale);
    context.fill();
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

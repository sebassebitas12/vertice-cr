const MAX_PROMPT_LENGTH = 3000;
const MAX_REFERENCE_BYTES = 4 * 1024 * 1024;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const MAX_REFERENCES = 4;

function json(body, status) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

async function matchesToken(request, expected) {
  const supplied = request.headers.get('Authorization') || '';
  if (!expected || !supplied.startsWith('Bearer ')) return false;
  const encoder = new TextEncoder();
  const [actualHash, expectedHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(supplied.slice(7))),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ]);
  const actual = new Uint8Array(actualHash);
  const wanted = new Uint8Array(expectedHash);
  let difference = 0;
  for (let index = 0; index < actual.length; index += 1) {
    difference |= actual[index] ^ wanted[index];
  }
  return difference === 0;
}

function isAllowedCatalogImage(rawUrl, supabaseUrl) {
  try {
    const image = new URL(rawUrl);
    const storage = new URL(supabaseUrl);
    return image.protocol === 'https:' &&
      image.origin === storage.origin &&
      image.pathname.startsWith('/storage/v1/object/public/catalog-media/') &&
      !image.username && !image.password;
  } catch {
    return false;
  }
}

async function loadReferenceImage(rawUrl, env) {
  if (!isAllowedCatalogImage(rawUrl, env.SUPABASE_URL)) {
    throw new Error('INVALID_CATALOG_IMAGE');
  }

  const source = await fetch(rawUrl, {
    redirect: 'error',
    cf: {
      image: {
        width: 511,
        height: 511,
        fit: 'scale-down',
        format: 'jpeg',
        quality: 82,
      },
    },
  });
  const mime = source.headers.get('Content-Type') || '';
  if (!source.ok || !mime.startsWith('image/')) {
    throw new Error('CATALOG_IMAGE_UNAVAILABLE');
  }

  const bytes = await source.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_REFERENCE_BYTES) {
    throw new Error('CATALOG_IMAGE_SIZE_INVALID');
  }
  return new Blob([bytes], { type: 'image/jpeg' });
}

function readModelInput(form) {
  const model = String(form.get('model') || '');
  if (!/^@cf\/[a-z0-9-]+\/[a-z0-9._-]+$/i.test(model)) {
    throw new Error('INVALID_MODEL');
  }
  return model;
}

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') {
      return json({ error: 'Method not allowed' }, 405);
    }
    if (!await matchesToken(request, env.API_TOKEN)) {
      return json({ error: 'Unauthorized' }, 401);
    }

    const declaredLength = Number(request.headers.get('Content-Length') || 0);
    if (declaredLength > 64 * 1024) {
      return json({ error: 'Request too large' }, 413);
    }

    try {
      const input = await request.formData();
      const prompt = String(input.get('prompt') || '').trim();
      const width = Number(input.get('width'));
      const height = Number(input.get('height'));
      const model = readModelInput(input);
      if (!prompt || prompt.length > MAX_PROMPT_LENGTH) {
        return json({ error: 'Invalid prompt' }, 400);
      }
      if (!Number.isInteger(width) || !Number.isInteger(height) ||
        width < 256 || height < 256 || width > 1920 || height > 1920) {
        return json({ error: 'Invalid image dimensions' }, 400);
      }

      const referenceUrls = [];
      for (let index = 0; index < MAX_REFERENCES; index += 1) {
        const value = input.get('reference_url_' + index);
        if (value == null) continue;
        if (typeof value !== 'string' || !value.startsWith('https://')) {
          return json({ error: 'Invalid catalog reference' }, 400);
        }
        referenceUrls.push(value);
      }
      if (referenceUrls.length > MAX_REFERENCES) {
        return json({ error: 'Too many references' }, 400);
      }

      const aiForm = new FormData();
      aiForm.append('prompt', prompt);
      aiForm.append('width', String(width));
      aiForm.append('height', String(height));
      for (const [index, url] of referenceUrls.entries()) {
        const blob = await loadReferenceImage(url, env);
        aiForm.append('input_image_' + index, blob, 'catalog-reference-' + index + '.jpg');
      }

      const serialized = new Response(aiForm);
      const result = await env.AI.run(model, {
        multipart: {
          body: serialized.body,
          contentType: serialized.headers.get('content-type'),
        },
      });
      if (typeof result?.image !== 'string' ||
        result.image.length > Math.ceil(MAX_OUTPUT_BYTES / 3) * 4) {
        return json({ error: 'Model returned no usable image' }, 502);
      }

      const bytes = Uint8Array.from(atob(result.image), (character) => character.charCodeAt(0));
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_OUTPUT_BYTES) {
        return json({ error: 'Generated image is too large' }, 413);
      }
      return new Response(bytes, {
        headers: {
          'Content-Type': 'image/png',
          'Cache-Control': 'no-store',
          'X-Image-Model': model,
        },
      });
    } catch (error) {
      const message = String(error?.message || '');
      const rateLimited = /quota|rate.?limit|429|neurons/i.test(message);
      return json(
        { error: rateLimited ? 'AI_DAILY_QUOTA_REACHED' : 'CAMPAIGN_IMAGE_FAILED' },
        rateLimited ? 429 : 502
      );
    }
  },
};

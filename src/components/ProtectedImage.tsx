import { useEffect, useRef, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';
import { buildTelegramFileUrl } from '../services/workspaceService';

const THUMB_CACHE_NAME = 'lensaarsip-thumbs-v1';

async function downsampleBlobToThumb(blob: Blob, maxDim = 320): Promise<Blob> {
  if (blob.size <= 45 * 1024) return blob;
  try {
    const bmp = await createImageBitmap(blob);
    try {
      const longest = Math.max(bmp.width, bmp.height, 1);
      const scale = Math.min(1, maxDim / longest);
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return blob;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bmp, 0, 0, w, h);
      const out = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.72)
      );
      return out && out.size > 0 ? out : blob;
    } finally {
      bmp.close();
    }
  } catch {
    return blob;
  }
}

interface ProtectedImageProps {
  photoId: string;
  telegramFileId?: string | null;
  thumbTelegramFileId?: string | null;
  readSeal?: string | null;
  assetUrl?: string | null;
  thumbMode?: boolean;
  alt: string;
  token?: string | null;
  requiresAuth?: boolean;
  className?: string;
}

export function ProtectedImage({
  photoId,
  telegramFileId,
  thumbTelegramFileId,
  readSeal,
  assetUrl,
  thumbMode = false,
  alt,
  token,
  requiresAuth = false,
  className = '',
}: ProtectedImageProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(!thumbMode);
  const [preferFullFallback, setPreferFullFallback] = useState(false);

  const effectiveFileId =
    thumbMode && thumbTelegramFileId && !preferFullFallback
      ? thumbTelegramFileId
      : telegramFileId;

  const directUrl = assetUrl
    ? assetUrl
    : effectiveFileId
    ? buildTelegramFileUrl(effectiveFileId, readSeal)
    : null;

  const needsLegacyThumbCache =
    thumbMode && !assetUrl && !thumbTelegramFileId && Boolean(telegramFileId);

  const [src, setSrc] = useState<string | null>(
    !inView || needsLegacyThumbCache
      ? null
      : directUrl
      ? directUrl
      : requiresAuth
      ? null
      : `/api/photos/${encodeURIComponent(photoId)}/view`
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setPreferFullFallback(false);
    setFailed(false);
  }, [photoId, telegramFileId, thumbTelegramFileId, readSeal, assetUrl]);

  useEffect(() => {
    if (!thumbMode) {
      setInView(true);
      return;
    }
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setInView(true);
            observer.disconnect();
            break;
          }
        }
      },
      { rootMargin: '180px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [thumbMode, photoId]);

  useEffect(() => {
    if (!inView) {
      setSrc(null);
      return;
    }

    setFailed(false);

    // Legacy photo without Telegram thumb ID: check/populate local CacheStorage 320px thumbnail
    if (needsLegacyThumbCache && telegramFileId) {
      let revoked = false;
      let objectUrl: string | null = null;
      const controller = new AbortController();
      const cacheKey = `/__lensaarsip_thumb_v1/${encodeURIComponent(telegramFileId)}`;

      (async () => {
        try {
          if (typeof window !== 'undefined' && 'caches' in window) {
            const cache = await window.caches.open(THUMB_CACHE_NAME);
            const cachedResp = await cache.match(cacheKey);
            if (cachedResp) {
              const cachedBlob = await cachedResp.blob();
              if (!revoked && cachedBlob.size > 0) {
                objectUrl = URL.createObjectURL(cachedBlob);
                setSrc(objectUrl);
                return;
              }
            }
          }

          const resp = await fetch(
            buildTelegramFileUrl(telegramFileId, readSeal, { thumb: true }),
            { signal: controller.signal }
          );
          if (!resp.ok) throw new Error('Gagal memuat thumbnail');
          const rawBlob = await resp.blob();
          const thumbBlob = await downsampleBlobToThumb(rawBlob, 320);

          if (typeof window !== 'undefined' && 'caches' in window) {
            window.caches
              .open(THUMB_CACHE_NAME)
              .then((cache) =>
                cache.put(
                  cacheKey,
                  new Response(thumbBlob, {
                    headers: { 'Content-Type': 'image/jpeg' },
                  })
                )
              )
              .catch(() => {});
          }

          if (!revoked) {
            objectUrl = URL.createObjectURL(thumbBlob);
            setSrc(objectUrl);
          }
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!revoked) setFailed(true);
        }
      })();

      return () => {
        revoked = true;
        controller.abort();
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      };
    }

    if (directUrl) {
      setSrc(directUrl);
      return;
    }

    if (!requiresAuth) {
      setSrc(`/api/photos/${encodeURIComponent(photoId)}/view`);
      return;
    }

    if (!token) {
      setSrc(null);
      return;
    }

    let revoked = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    fetch(`/api/photos/${encodeURIComponent(photoId)}/view`, {
      headers: { Authorization: `Bearer ${token}` },
      signal: controller.signal,
    })
      .then((res) => {
        if (!res.ok) throw new Error('Gagal memuat gambar');
        return res.blob();
      })
      .then((blob) => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!revoked) setFailed(true);
      });

    return () => {
      revoked = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [inView, needsLegacyThumbCache, telegramFileId, photoId, directUrl, token, requiresAuth]);

  const handleImageError = () => {
    if (thumbMode && thumbTelegramFileId && !preferFullFallback && telegramFileId) {
      setPreferFullFallback(true);
      return;
    }
    setFailed(true);
  };

  if (failed || !src) {
    const needsMinHeight = thumbMode && !className.includes('h-full');
    return (
      <div
        ref={containerRef}
        className={`flex flex-col items-center justify-center bg-[#F3F4F6] dark:bg-[#18181C] text-[#6B7280] dark:text-[#71717A] ${
          needsMinHeight ? 'min-h-[160px]' : ''
        } ${className}`}
        aria-label={alt}
      >
        <ImageIcon className="w-5 h-5 opacity-50" />
        {failed && (
          <span className="text-[11px] px-2 mt-1.5 text-center truncate max-w-full">
            Pratinjau tidak tersedia
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={className}
      loading="lazy"
      decoding="async"
    />
  );
}

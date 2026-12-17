import { useEffect, useState } from 'react';
import { Image as ImageIcon } from 'lucide-react';

interface ProtectedImageProps {
  photoId: string;
  telegramFileId?: string | null;
  assetUrl?: string | null;
  alt: string;
  token?: string | null;
  requiresAuth?: boolean;
  className?: string;
}

export function ProtectedImage({
  photoId,
  telegramFileId,
  assetUrl,
  alt,
  token,
  requiresAuth = false,
  className = '',
}: ProtectedImageProps) {
  const directUrl = assetUrl
    ? assetUrl
    : telegramFileId
    ? `/api/telegram/file/${encodeURIComponent(telegramFileId)}`
    : null;

  const [src, setSrc] = useState<string | null>(
    directUrl ? directUrl : requiresAuth ? null : `/api/photos/${encodeURIComponent(photoId)}/view`
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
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
  }, [photoId, directUrl, token, requiresAuth]);

  if (failed || !src) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-zinc-100 text-zinc-400 ${className}`}
        aria-label={alt}
      >
        <ImageIcon className="w-6 h-6 mb-2 opacity-60" />
        <span className="text-xs px-3 text-center truncate max-w-full">
          {failed ? 'Pratinjau tidak tersedia' : 'Memuat gambar...'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
      loading="lazy"
    />
  );
}

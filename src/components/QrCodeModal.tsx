import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, Download, QrCode, X } from 'lucide-react';
import type { Folder } from '../types';

interface QrCodeModalProps {
  folder: Folder | null;
  onClose: () => void;
  onCopyLink: (folder: Folder) => void;
  copied: boolean;
}

export function QrCodeModal({ folder, onClose, onCopyLink, copied }: QrCodeModalProps) {
  const [dataUrl, setDataUrl] = useState<string>('');

  const shareUrl = folder ? `${window.location.origin}/f/${encodeURIComponent(folder.slug)}` : '';

  useEffect(() => {
    if (!folder || !shareUrl) {
      setDataUrl('');
      return;
    }
    let active = true;
    QRCode.toDataURL(shareUrl, {
      width: 512,
      margin: 2,
      color: { dark: '#111827', light: '#FFFFFF' },
    })
      .then((url) => {
        if (active) setDataUrl(url);
      })
      .catch(() => {
        if (active) setDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [folder, shareUrl]);

  useEffect(() => {
    if (!folder) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [folder, onClose]);

  if (!folder) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/55 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={`QR Code ${folder.name}`}
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm bg-white dark:bg-[#121215] border border-[#E6E8EC] dark:border-[#232329] rounded-2xl shadow-2xl overflow-hidden"
      >
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-[#E6E8EC] dark:border-[#232329]">
          <div className="flex items-center gap-2 min-w-0">
            <QrCode className="w-4 h-4 text-[#4F46E5] dark:text-[#6366F1] shrink-0" />
            <h2 className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] truncate">
              Bagikan QR Code
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#6B7280] hover:text-[#111827] dark:text-[#71717A] dark:hover:text-[#F4F4F5] cursor-pointer"
            aria-label="Tutup QR Code"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-6 space-y-4 text-center">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-[#111827] dark:text-[#F4F4F5] truncate">
              {folder.name}
            </p>
            <p className="text-[11px] font-mono text-[#6B7280] dark:text-[#71717A] truncate">
              /f/{folder.slug}
            </p>
          </div>

          <div className="mx-auto w-56 h-56 rounded-2xl bg-white border border-[#E6E8EC] p-3 flex items-center justify-center">
            {dataUrl ? (
              <img
                src={dataUrl}
                alt={`QR Code untuk ${folder.name}`}
                className="w-full h-full object-contain"
              />
            ) : (
              <span className="text-xs text-[#6B7280]">Membuat QR Code...</span>
            )}
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onCopyLink(folder)}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-[#E6E8EC] dark:border-[#232329] bg-[#F8F9FA] dark:bg-[#0A0A0B] text-[#111827] dark:text-[#F4F4F5] hover:opacity-90 cursor-pointer"
            >
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copied ? 'Disalin' : 'Salin Link'}</span>
            </button>
            {dataUrl && (
              <a
                href={dataUrl}
                download={`qr-${folder.slug}.png`}
                className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg bg-[#4F46E5] dark:bg-[#6366F1] text-white hover:opacity-90"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Unduh PNG</span>
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

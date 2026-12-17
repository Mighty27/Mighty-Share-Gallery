declare module 'piexifjs' {
  export const ImageIFD: Record<string, number>;
  export const ExifIFD: Record<string, number>;
  export const GPSIFD: Record<string, number>;
  export function dump(exifObj: {
    '0th'?: Record<number, unknown>;
    Exif?: Record<number, unknown>;
    GPS?: Record<number, unknown>;
    Interop?: Record<number, unknown>;
    '1st'?: Record<number, unknown>;
    thumbnail?: string | null;
  }): string;
  export function insert(exifBytes: string, jpegBinaryString: string): string;
}

declare module 'dcraw' {
  export default function dcraw(
    buffer: Uint8Array,
    options?: {
      exportAsTiff?: boolean;
      useCameraWhiteBalance?: boolean;
      use16BitLinearMode?: boolean;
      setHalfSizeMode?: boolean;
      setHighlightMode?: number;
    }
  ): Uint8Array;
}

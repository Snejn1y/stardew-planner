/** Export files and share links for a plan payload (a string; this module knows nothing about its content). */
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';

const PREFIX = '#p=';

export function toFile(name: string, data: string): Blob {
  return new File([data], name, { type: 'application/json' });
}

/**
 * Hand a file to the user: the share sheet on touch devices that can share files (iPad: "Зберегти зображення",
 * Files, AirDrop), otherwise a download. False when the user closed the share sheet.
 */
export async function saveBlob(blob: Blob, name: string): Promise<boolean> {
  const file = new File([blob], name, { type: blob.type });
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  if (touch && typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file] });
      return true;
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return false;
      // NotAllowedError (no user gesture left) and the like: fall back to a download.
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
  return true;
}

export function encodeHash(data: string): string {
  return PREFIX + compressToEncodedURIComponent(data);
}

/** The payload of a "#p=…" hash, or null when it is not one or does not decompress. */
export function decodeHash(hash: string): string | null {
  const h = hash.startsWith('#') ? hash : `#${hash}`;
  if (!h.startsWith(PREFIX)) return null;
  try {
    const out = decompressFromEncodedURIComponent(h.slice(PREFIX.length));
    return out ? out : null;
  } catch {
    return null;
  }
}

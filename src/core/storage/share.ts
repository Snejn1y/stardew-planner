/** Export files and share links for a plan payload (a string; this module knows nothing about its content). */
import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from 'lz-string';

const PREFIX = '#p=';

export function toFile(name: string, data: string): Blob {
  return new File([data], name, { type: 'application/json' });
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

export function isMagnetUrl(raw: string): boolean {
  const trimmed = raw.trim();
  return trimmed.length >= 8 && trimmed.slice(0, 8).toLowerCase() === "magnet:?";
}

export function isBareInfoHash(raw: string): boolean {
  const trimmed = raw.trim();
  return (
    /^[0-9a-fA-F]{40}$/.test(trimmed) || /^[A-Za-z2-7]{32}$/.test(trimmed)
  );
}

export function isTorrentHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return false;
    }
    return parsed.pathname.toLowerCase().endsWith(".torrent");
  } catch {
    return false;
  }
}

export function isTorrentInput(raw: string): boolean {
  return isMagnetUrl(raw) || isBareInfoHash(raw) || isTorrentHttpUrl(raw);
}

export function parseMagnetDisplayName(raw: string): string | null {
  if (!isMagnetUrl(raw)) return null;
  try {
    const params = new URLSearchParams(raw.trim().slice(8));
    const dn = params.get("dn")?.trim();
    return dn && dn.length > 0 ? dn : null;
  } catch {
    return null;
  }
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export async function readDroppedTorrentFile(
  file: File,
): Promise<{ url: null; torrentBytesB64: string; filename: string }> {
  const buf = await file.arrayBuffer();
  return {
    url: null,
    torrentBytesB64: arrayBufferToBase64(buf),
    filename: file.name,
  };
}

// Branding for Director guest links (g-<station>-<code>).
// To brand a station: add it below, and drop its logo at public/brands/<station>.png (or .jpg / .webp).
// Stations not listed here keep the plain Peak Link look.
import fs from 'fs';
import path from 'path';

export type Branding = {
  displayName: string | null;
  businessName: string | null;
  accentColor: string;
  photoUrl: string | null;
  showBranding: boolean; // false hides "Powered by Peak Link"
};

type Brand = { displayName: string; tagline?: string; accent?: string; showPoweredBy?: boolean };

// Keys are the station name used in the Director link (lowercase).
const STATIONS: Record<string, Brand> = {
  'agora-demo': { displayName: 'Agora Broadcasting', tagline: 'agorabroadcasting.com' },
};

const DEFAULT_ACCENT = '#F2A93B';

export const GENERIC: Branding = {
  displayName: null, businessName: null, accentColor: DEFAULT_ACCENT, photoUrl: null, showBranding: true,
};

// "g-roanoketv-ab12cd" -> "roanoketv"; "g-agora-demo-grpab12cd" -> "agora-demo"
export function stationFromRoom(roomId: string): string | null {
  const m = /^g-(.+)-(?:grp)?[a-z0-9]{6}$/.exec(roomId);
  return m ? m[1] : null;
}

function logoFor(station: string): string | null {
  for (const ext of ['png', 'jpg', 'jpeg', 'webp', 'svg']) {
    try {
      if (fs.existsSync(path.join(process.cwd(), 'public', 'brands', `${station}.${ext}`))) return `/brands/${station}.${ext}`;
    } catch { /* ignore */ }
  }
  return null;
}

export function brandingForRoom(roomId: string): Branding {
  const station = stationFromRoom(roomId);
  const b = station ? STATIONS[station] : undefined;
  if (!station || !b) return GENERIC;
  return {
    displayName: b.displayName,
    businessName: b.tagline || null,
    accentColor: b.accent || DEFAULT_ACCENT,
    photoUrl: logoFor(station),
    showBranding: b.showPoweredBy ?? true,
  };
}

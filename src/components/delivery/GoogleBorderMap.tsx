export interface Bounds {
  north: number;
  south: number;
  east: number;
  west: number;
}

interface GoogleBorderMapProps {
  placeId: string;
  name: string;
  /** Google's box around the border; frames the map on it. Without it Google picks the view. */
  bounds?: Bounds | null;
  height?: number;
  className?: string;
}

// Rough frame width, only used to choose a zoom that fits the whole border.
const FRAME_W = 720;

/** Highest whole zoom at which the box still fits the frame (Web Mercator). */
function zoomToFit(b: Bounds, height: number): number {
  const latRad = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  const lngFrac = Math.abs(b.east - b.west) / 360;
  const latFrac = Math.abs(latRad(b.north) - latRad(b.south)) / (2 * Math.PI);
  const zl = Math.log2(FRAME_W / 256 / Math.max(lngFrac, 1e-9));
  const zt = Math.log2(height / 256 / Math.max(latFrac, 1e-9));
  return Math.max(10, Math.min(17, Math.floor(Math.min(zl, zt) - 0.15)));
}

/**
 * Google's own map of one place, with the dotted border Google Maps draws
 * for it. Google doesn't hand that outline to apps, but its embedded map
 * shows it, so this is exactly the border a Google-border zone follows.
 */
export default function GoogleBorderMap({ placeId, name, bounds, height = 380, className }: GoogleBorderMapProps) {
  const params = new URLSearchParams({ key: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '', q: `place_id:${placeId}` });
  if (bounds) {
    params.set('center', `${(bounds.north + bounds.south) / 2},${(bounds.east + bounds.west) / 2}`);
    params.set('zoom', String(zoomToFit(bounds, height)));
  }
  return (
    <iframe
      title={`Google’s border for ${name}`}
      src={`https://www.google.com/maps/embed/v1/place?${params}`}
      loading="lazy"
      // Google checks the page's address against the key's allowed websites.
      referrerPolicy="no-referrer-when-downgrade"
      allowFullScreen
      className={className}
      style={{ width: '100%', height, border: 0, display: 'block' }}
    />
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleMap, Polygon, useJsApiLoader } from '@react-google-maps/api';
import { CheckCircle2, Circle as CircleIcon, Info, Loader2, MousePointerClick, Shapes } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import CoordinateEntry from './CoordinateEntry';
import deliveryService from '../../services/deliveryService';
import PlaceSearch, { type PickedPlace } from './PlaceSearch';
import { areaKm2, centroid, circlePolygon, formatArea, type LatLng } from './zone-shape';

interface ZoneShapeEditorProps {
  /** Starting shape; later edits flow out through onChange only. */
  initialShape: LatLng[] | null;
  onChange: (shape: LatLng[]) => void;
  /** Called with the picked place's name, e.g. to suggest the zone's name. */
  onPlaceNamed?: (name: string) => void;
}

type Lookup =
  | { status: 'looking'; name: string }
  | { status: 'outline'; name: string; areaKm2: number; estimated?: boolean; neighbours?: string[] }
  | { status: 'circle'; name: string; unavailable: boolean };

const ACCRA = { lat: 5.6037, lng: -0.187 };
const CIRCLE_SIZES = [2, 5, 10];
const STYLE = { fillColor: '#16a34a', fillOpacity: 0.15, strokeColor: '#16a34a', strokeWeight: 2 };

// The polygon and the map's centre are deliberately *uncontrolled*: we seed
// them, Google owns them during editing, and we read the result back. The
// old circle passed every intermediate drag position back in as props and
// re-centred the map on the shape — the map then panned under the cursor
// mid-drag, so the shape ran away "way further" than the mouse moved.
export default function ZoneShapeEditor({ initialShape, onChange, onPlaceNamed }: ZoneShapeEditorProps) {
  const { isLoaded, loadError } = useJsApiLoader({
    googleMapsApiKey: import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '',
    id: 'dwom-admin-google-maps',
  });

  // `seed` only changes when we replace the shape (search, reset); the
  // Polygon calls setPaths() only then.
  const [seed, setSeed] = useState<{ points: LatLng[]; version: number } | null>(() =>
    initialShape && initialShape.length >= 3 ? { points: initialShape, version: 0 } : null,
  );
  const [current, setCurrent] = useState<LatLng[] | null>(initialShape);
  const [mapCenter, setMapCenter] = useState<LatLng>(() => (initialShape?.length ? centroid(initialShape) : ACCRA));
  const [polygon, setPolygon] = useState<google.maps.Polygon | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const dragging = useRef(false);
  const [lookup, setLookup] = useState<Lookup | null>(null);
  // The last real outline found, so the admin can go back to it after trying a circle.
  const [outline, setOutline] = useState<{ name: string; points: LatLng[]; estimated?: boolean; neighbours?: string[] } | null>(null);
  const pickToken = useRef(0);

  const commit = useCallback(() => {
    if (!polygon) return;
    const pts = polygon
      .getPath()
      .getArray()
      .map((p) => ({ lat: p.lat(), lng: p.lng() }));
    setCurrent(pts);
    onChange(pts);
  }, [polygon, onChange]);

  // Re-attach to the path whenever the polygon (re)loads or is re-seeded.
  useEffect(() => {
    if (!polygon) return;
    const path = polygon.getPath();
    const listeners = (['set_at', 'insert_at', 'remove_at'] as const).map((ev) =>
      path.addListener(ev, () => {
        // Moving the whole shape fires set_at for every corner; wait for dragend.
        if (!dragging.current) commit();
      }),
    );
    return () => listeners.forEach((l) => l.remove());
  }, [polygon, seed?.version, commit]);

  const fitTo = (pts: LatLng[]) => {
    if (!mapRef.current || pts.length < 3) return;
    const b = new google.maps.LatLngBounds();
    pts.forEach((p) => b.extend(p));
    mapRef.current.fitBounds(b, 48);
  };

  const replaceShape = (pts: LatLng[]) => {
    setSeed((s) => ({ points: pts, version: (s?.version ?? 0) + 1 }));
    setCurrent(pts);
    onChange(pts);
    fitTo(pts);
  };

  const resetToCircle = (km: number) => {
    const center = current?.length ? centroid(current) : mapCenter;
    setLookup(null);
    replaceShape(circlePolygon(center, km));
  };

  // Search: start from the place's real outline when one is on record,
  // otherwise a 5 km circle around it.
  const pickPlace = async (p: PickedPlace) => {
    const token = ++pickToken.current;
    const center = { lat: p.lat, lng: p.lng };
    setMapCenter(center);
    setLookup({ status: 'looking', name: p.name });
    onPlaceNamed?.(p.name);
    let found: { points: LatLng[]; areaKm2: number; estimated?: boolean; neighbours?: string[] } | null = null;
    let unavailable = false;
    try {
      const b = await deliveryService.placeBoundary(p.name, p.lat, p.lng);
      if (b.found && b.points && b.points.length >= 3) found = { points: b.points, areaKm2: b.areaKm2 ?? areaKm2(b.points), estimated: b.estimated, neighbours: b.neighbours };
      else unavailable = !!b.unavailable;
    } catch {
      unavailable = true;
    }
    if (token !== pickToken.current) return; // a newer search took over
    if (found) {
      setOutline({ name: p.name, points: found.points, estimated: found.estimated, neighbours: found.neighbours });
      setLookup({ status: 'outline', name: p.name, areaKm2: found.areaKm2, estimated: found.estimated, neighbours: found.neighbours });
      replaceShape(found.points);
    } else {
      setOutline(null);
      setLookup({ status: 'circle', name: p.name, unavailable });
      replaceShape(circlePolygon(center, 5));
    }
  };

  return (
    <div className="grid gap-4">
      <div className="grid gap-1.5">
        <Label htmlFor="zone-center">{seed ? 'Move the zone to' : 'Where is this zone?'}</Label>
        <PlaceSearch
          id="zone-center"
          placeholder='Search an area, e.g. "Burma Camp", "East Legon"'
          showPickedLabel={false}
          onPick={(p) => void pickPlace(p)}
        />
        {lookup?.status === 'looking' && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            Finding the outline of {lookup.name}…
          </p>
        )}
        {lookup?.status === 'outline' && lookup.estimated && (
          <div className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-900">
            <Info className="mt-px size-3.5 shrink-0 text-amber-600" />
            <span>
              Estimated outline of <span className="font-medium">{lookup.name}</span> ({formatArea(lookup.areaKm2)}). The map has no official border for it, so this covers the area closer to {lookup.name} than to
              {lookup.neighbours?.length ? ` ${lookup.neighbours.slice(0, 4).join(', ')}` : ' its neighbours'}. Check the edges and drag corners to match where you deliver.
              <span className="mt-0.5 block text-amber-900/60">Places © OpenStreetMap contributors</span>
            </span>
          </div>
        )}
        {lookup?.status === 'outline' && !lookup.estimated && (
          <div className="flex items-start gap-2 rounded-md bg-emerald-500/10 px-3 py-2 text-xs text-emerald-900">
            <CheckCircle2 className="mt-px size-3.5 shrink-0 text-emerald-600" />
            <span>
              Using the real outline of <span className="font-medium">{lookup.name}</span> ({formatArea(lookup.areaKm2)}). Drag the corners if you deliver to a smaller or bigger area.
              <span className="mt-0.5 block text-emerald-900/60">Outline © OpenStreetMap contributors</span>
            </span>
          </div>
        )}
        {lookup?.status === 'circle' && (
          <div className="flex items-start gap-2 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" />
            <span>
              {lookup.unavailable ? `Couldn’t load the outline of ${lookup.name} right now` : `No outline on record for ${lookup.name}`}, so it starts as a 5 km circle. Reshape it on the map, or enter coordinates below.
            </span>
          </div>
        )}
      </div>

      {loadError && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800">
          The map couldn’t load, so the zone’s shape can’t be edited right now. Check the Google Maps API key.
        </p>
      )}

      {isLoaded && (
        <div className="overflow-hidden rounded-lg border">
          <div className="relative">
            <GoogleMap
              center={mapCenter}
              zoom={12}
              mapContainerStyle={{ width: '100%', height: '380px' }}
              onLoad={(map) => {
                mapRef.current = map;
                if (seed) fitTo(seed.points);
              }}
              options={{
                streetViewControl: false,
                mapTypeControl: true,
                fullscreenControl: true,
                clickableIcons: false,
                gestureHandling: 'greedy',
              }}
            >
              {seed && (
                <Polygon
                  key="zone"
                  paths={seed.points}
                  editable
                  draggable
                  options={STYLE}
                  onLoad={setPolygon}
                  onUnmount={() => setPolygon(null)}
                  onDragStart={() => {
                    dragging.current = true;
                  }}
                  onDragEnd={() => {
                    dragging.current = false;
                    commit();
                  }}
                  onRightClick={(e) => {
                    // Polygon clicks are PolyMouseEvents; the wrapper types them as MapMouseEvent.
                    const vertex = (e as google.maps.PolyMouseEvent).vertex;
                    const path = polygon?.getPath();
                    if (path && vertex != null && path.getLength() > 3) path.removeAt(vertex);
                  }}
                />
              )}
            </GoogleMap>
            {!seed && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-background/60 text-sm text-muted-foreground backdrop-blur-[1px]">
                Search for a place above, or enter coordinates below, to start the zone.
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/40 px-3 py-2">
            <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <MousePointerClick className="size-3.5 shrink-0" />
              Drag a corner to reshape · drag a midpoint to add a corner · right-click a corner to remove it · drag inside to move
            </p>
            {current && current.length >= 3 && (
              <span className="text-xs font-medium tabular-nums">
                {formatArea(areaKm2(current))} · {current.length} corners
              </span>
            )}
          </div>
        </div>
      )}

      <CoordinateEntry
        current={current}
        onApply={(pts) => {
          setLookup(null);
          setMapCenter(centroid(pts));
          replaceShape(pts);
        }}
      />

      {seed && (
        <div className="flex flex-wrap items-center gap-2">
          {outline && lookup?.status !== 'outline' && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                setLookup({ status: 'outline', name: outline.name, areaKm2: areaKm2(outline.points), estimated: outline.estimated, neighbours: outline.neighbours });
                replaceShape(outline.points);
              }}
            >
              <Shapes />
              Use the {outline.name} outline
            </Button>
          )}
          <span className="text-xs text-muted-foreground">Start over as a circle:</span>
          {CIRCLE_SIZES.map((km) => (
            <Button key={km} type="button" variant="outline" size="xs" onClick={() => resetToCircle(km)}>
              <CircleIcon />
              {km} km
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}

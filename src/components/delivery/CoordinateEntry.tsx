import { useState } from 'react';
import { ChevronDown, Hash } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Textarea } from '@/components/ui/textarea';
import { centroid, circlePolygon, type LatLng } from './zone-shape';

interface CoordinateEntryProps {
  /** The shape as it is now, used to prefill the fields when the panel opens. */
  current: LatLng[] | null;
  onApply: (shape: LatLng[]) => void;
}

// Rough box around Ghana, only used to warn about swapped or mistyped numbers.
const GHANA = { minLat: 4.5, maxLat: 11.3, minLng: -3.4, maxLng: 1.3 };
const inGhana = (p: LatLng) => p.lat >= GHANA.minLat && p.lat <= GHANA.maxLat && p.lng >= GHANA.minLng && p.lng <= GHANA.maxLng;
const validPoint = (p: LatLng) => Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180;

const fmt = (n: number) => String(Math.round(n * 1e6) / 1e6);

/**
 * Reads every number in the text and pairs them up as latitude, longitude.
 * Accepts "5.6037, -0.187" per line, Google Maps' copied format, tabs from a
 * spreadsheet, or brackets: anything where latitude comes before longitude.
 */
function parseCorners(text: string): LatLng[] | string {
  const nums = (text.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (nums.length === 0) return 'Enter at least 3 corners, one "latitude, longitude" per line.';
  if (nums.length % 2 !== 0) return 'One of the corners is missing a number. Each needs a latitude and a longitude.';
  const pts: LatLng[] = [];
  for (let i = 0; i < nums.length; i += 2) pts.push({ lat: nums[i], lng: nums[i + 1] });
  if (pts.some((p) => !validPoint(p))) return 'Latitude must be between -90 and 90, longitude between -180 and 180.';
  // A closed ring (first corner repeated at the end) is fine: drop the repeat.
  const first = pts[0];
  const last = pts[pts.length - 1];
  if (pts.length > 3 && first.lat === last.lat && first.lng === last.lng) pts.pop();
  if (pts.length < 3) return 'A zone needs at least 3 corners.';
  return pts;
}

export default function CoordinateEntry({ current, onApply }: CoordinateEntryProps) {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<'circle' | 'corners'>('circle');
  const [lat, setLat] = useState('');
  const [lng, setLng] = useState('');
  const [radius, setRadius] = useState('5');
  const [corners, setCorners] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);

  const prefill = () => {
    if (!current || current.length < 3) return;
    const c = centroid(current);
    setLat(fmt(c.lat));
    setLng(fmt(c.lng));
    setCorners(current.map((p) => `${fmt(p.lat)}, ${fmt(p.lng)}`).join('\n'));
  };

  const apply = (pts: LatLng[]) => {
    setProblem(null);
    setWarning(
      inGhana(centroid(pts))
        ? null
        : 'Applied, but this zone is outside Ghana. Check that latitude comes first (Accra is about 5.60, -0.19).',
    );
    onApply(pts);
  };

  const applyCircle = () => {
    const la = Number.parseFloat(lat);
    const ln = Number.parseFloat(lng);
    const km = Number.parseFloat(radius);
    if (!Number.isFinite(la) || !Number.isFinite(ln)) return setProblem('Enter both a latitude and a longitude.');
    if (!validPoint({ lat: la, lng: ln })) return setProblem('Latitude must be between -90 and 90, longitude between -180 and 180.');
    if (!Number.isFinite(km) || km <= 0 || km > 100) return setProblem('Enter a radius between 0.1 and 100 km.');
    apply(circlePolygon({ lat: la, lng: ln }, km));
  };

  const applyCorners = () => {
    const result = parseCorners(corners);
    if (typeof result === 'string') return setProblem(result);
    apply(result);
  };

  return (
    <Collapsible
      open={open}
      onOpenChange={(o) => {
        if (o) prefill();
        setOpen(o);
      }}
      className="rounded-lg border"
    >
      <CollapsibleTrigger asChild>
        <button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm font-medium hover:bg-muted/40">
          <span className="flex items-center gap-2">
            <Hash className="size-4 text-muted-foreground" />
            Enter coordinates
          </span>
          <ChevronDown className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`} />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className="grid gap-3 border-t px-3 py-3">
        <Tabs
          value={mode}
          onValueChange={(v) => {
            setMode(v as 'circle' | 'corners');
            setProblem(null);
            setWarning(null);
          }}
          className="gap-3"
        >
          <TabsList>
            <TabsTrigger value="circle">Centre and radius</TabsTrigger>
            <TabsTrigger value="corners">Corners</TabsTrigger>
          </TabsList>

          <TabsContent value="circle" className="grid gap-3">
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_120px]">
              <div className="grid gap-1.5">
                <Label htmlFor="zc-lat">Latitude</Label>
                <Input id="zc-lat" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="5.6037" className="tabular-nums" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="zc-lng">Longitude</Label>
                <Input id="zc-lng" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="-0.1870" className="tabular-nums" />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="zc-radius">Radius (km)</Label>
                <Input id="zc-radius" type="number" min={0.1} step={0.5} value={radius} onChange={(e) => setRadius(e.target.value)} className="tabular-nums" />
              </div>
            </div>
            <div>
              <Button type="button" size="sm" onClick={applyCircle}>
                Draw circle
              </Button>
            </div>
          </TabsContent>

          <TabsContent value="corners" className="grid gap-3">
            <div className="grid gap-1.5">
              <Label htmlFor="zc-corners">One corner per line, latitude first</Label>
              <Textarea
                id="zc-corners"
                value={corners}
                onChange={(e) => setCorners(e.target.value)}
                rows={6}
                placeholder={'5.6512, -0.1650\n5.6480, -0.1420\n5.6290, -0.1460\n5.6320, -0.1700'}
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">Go around the edge in order. You can paste straight from Google Maps or a spreadsheet.</p>
            </div>
            <div>
              <Button type="button" size="sm" onClick={applyCorners}>
                Draw shape
              </Button>
            </div>
          </TabsContent>
        </Tabs>

        {problem && <p className="text-xs text-destructive">{problem}</p>}
        {warning && <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800">{warning}</p>}
      </CollapsibleContent>
    </Collapsible>
  );
}

/** Minimal reader for the DASH manifests Facebook and Instagram embed in their pages. */

export interface DashRep {
  kind: 'video' | 'audio';
  url: string;
  bandwidth: number;
  width?: number;
  height?: number;
  /** Nominal quality from FBQualityLabel ("1080p" → 1080), the short side for portrait video. */
  quality?: number;
  codecs?: string;
}

const attr = (attrs: string, name: string) => attrs.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
const num = (v?: string) => (v && Number.isFinite(Number(v)) ? Number(v) : undefined);

export function parseDash(xml: string): DashRep[] {
  const reps: DashRep[] = [];
  for (const set of xml.matchAll(/<AdaptationSet([^>]*)>([\s\S]*?)<\/AdaptationSet>/g)) {
    for (const rep of set[2].matchAll(/<Representation([^>]*)>([\s\S]*?)<\/Representation>/g)) {
      const mime = attr(rep[1], 'mimeType') ?? attr(set[1], 'mimeType') ?? '';
      const base = rep[2].match(/<BaseURL>([^<]+)<\/BaseURL>/)?.[1];
      if (!base || !/^(video|audio)\//.test(mime)) continue;
      reps.push({
        kind: mime.startsWith('audio') ? 'audio' : 'video',
        url: base.replace(/&amp;/g, '&'),
        bandwidth: num(attr(rep[1], 'bandwidth')) ?? 0,
        width: num(attr(rep[1], 'width')),
        height: num(attr(rep[1], 'height')),
        quality: num(attr(rep[1], 'FBQualityLabel')?.replace(/p$/, '')),
        codecs: attr(rep[1], 'codecs') ?? attr(set[1], 'codecs'),
      });
    }
  }
  return reps;
}

export function codecName(codecs?: string): string {
  if (!codecs) return '';
  if (codecs.startsWith('av01')) return 'AV1';
  if (/^(hvc1|hev1)/.test(codecs)) return 'H.265';
  if (codecs.startsWith('vp09')) return 'VP9';
  if (codecs.startsWith('avc1')) return 'H.264';
  return '';
}

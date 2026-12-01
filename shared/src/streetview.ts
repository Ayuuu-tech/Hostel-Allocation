/**
 * Linked 360° views hosted on Google Maps / Street View (e.g. BMU's official virtual tour,
 * which is published there). They are shown through Google's own embed, which Google allows
 * anyone to use, so no images are copied.
 */
export interface StreetViewRef {
  pano: string;
  heading: number;
  pitch: number;
  /** Google's zoom level for the embed (0 = widest). */
  zoom: number;
  /** Where the panorama is. Google's embed needs a real nearby location, not 0,0. */
  lat?: number;
  lng?: number;
}

/** BML Munjal University campus, Sidhrawali (used when a link doesn't say where it is). */
export const BMU_CAMPUS = Object.freeze({ lat: 28.2468, lng: 76.8132 });

const EMBED_BASE = 'https://www.google.com/maps/embed?pb=';
// Classic Street View ids are 22 chars; user photo spheres look like "CAoSL..." (longer).
const PANO_ID = /^(?:CAoS[A-Za-z0-9_-]{30,}|[A-Za-z0-9_-]{22})$/;

export const isStreetViewEmbed = (url: string | null | undefined): url is string => !!url && url.startsWith(EMBED_BASE);

export function streetViewEmbedUrl({ pano, heading, pitch, zoom, lat = BMU_CAMPUS.lat, lng = BMU_CAMPUS.lng }: StreetViewRef) {
  const n = (x: number) => Number(x.toFixed(4));
  const c = (x: number) => Number(x.toFixed(6));
  // Same structure Google produces under Share → "Embed a map" for a Street View / photo sphere.
  return `${EMBED_BASE}!4v1!6m8!1m7!1s${pano}!2m2!1d${c(lat)}!2d${c(lng)}!3f${n(heading)}!4f${n(pitch)}!5f${n(zoom)}`;
}

/**
 * Understands what people paste:
 * - a Google Maps link to a photo sphere (…/@28.24,76.81,3a,75y,358h,70t/data=…!1sPANO!2e10…)
 * - Google's embed URL or the whole <iframe> embed code
 * - a bare panorama id
 * Returns null if no panorama id can be found.
 */
export function parseStreetViewInput(input: string): StreetViewRef | null {
  const text = input.trim();
  const src = /src="([^"]+)"/.exec(text)?.[1] ?? text; // pasted <iframe> embed code
  let decoded = src;
  try {
    decoded = decodeURIComponent(src);
  } catch {
    /* keep raw */
  }

  if (PANO_ID.test(decoded)) return { pano: decoded, heading: 0, pitch: 0, zoom: 0 };

  const pano = /!1s([A-Za-z0-9_-]{22,})/.exec(decoded)?.[1] ?? /[?&]panoid=([A-Za-z0-9_-]{22,})/.exec(decoded)?.[1];
  if (!pano || !PANO_ID.test(pano)) return null;

  // Embed format: !3f<heading>!4f<pitch>!5f<zoom>
  const f = (k: string) => Number(new RegExp(`!${k}f(-?[\\d.]+)`).exec(decoded)?.[1]);
  const d = (k: string) => Number(new RegExp(`!${k}d(-?[\\d.]+)`).exec(decoded)?.[1]);
  const where = (lat: number, lng: number) => (lat && lng && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : {});
  if (decoded.startsWith(EMBED_BASE) || /!3f-?[\d.]+/.test(decoded)) {
    return { pano, heading: f('3') || 0, pitch: f('4') || 0, zoom: f('5') || 0, ...where(d('1'), d('2')) };
  }
  // Maps URL format: @lat,lng,3a,<fov>y,<heading>h,<tilt>t  (tilt 90 = level; embed pitch 0 = level)
  const heading = Number(/,(-?[\d.]+)h/.exec(decoded)?.[1] ?? 0);
  const tilt = /,(-?[\d.]+)t/.exec(decoded)?.[1];
  const fov = Number(/,([\d.]+)y,/.exec(decoded)?.[1] ?? 75);
  const at = /@(-?[\d.]+),(-?[\d.]+),/.exec(decoded);
  return {
    pano,
    heading,
    pitch: tilt === undefined ? 0 : Number(tilt) - 90,
    zoom: Math.max(0, Math.min(4, Math.log2(90 / fov))), // ≈ how Google maps field of view to zoom
    ...(at ? where(Number(at[1]), Number(at[2])) : {}),
  };
}

/** BMU's official virtual tour scenes for hostels (published on Google Maps by the university's tour provider). */
export const BMU_HOSTEL_SCENES = Object.freeze({
  entrance: { label: 'Hostel entrance', pano: 'CAoSLEFGMVFpcFBZTERPNFg3VnJES1BFVG1BZ0N1clRiZkJGYy1mcDMtM05PNkYx', heading: 0.05, pitch: -0.59, zoom: 0.206 },
  boysCommon: { label: 'Boys common room', pano: 'CAoSLEFGMVFpcFBXcGhMemNERGxhckRCa1FwZE50YzUtQXlNdDNJaUpaZ1BvbFhy', heading: 10.18, pitch: -4.29, zoom: 0.254 },
  girlsCommon: { label: 'Girls common room', pano: 'CAoSLEFGMVFpcE5Qa3Jyc01XX19IejNLRnRrdzNaUUpiaU5zV3JSbDVlZnpBQzFs', heading: 246.84, pitch: -1.41, zoom: 0.206 },
  boysDouble: { label: 'Boys double occupancy room', pano: 'CAoSLEFGMVFpcE43NFVoeGlZUk91NVYteFpQVTBLSmlKYWFKOW0xU2F2YjlhVmVR', heading: 358.28, pitch: -20.65, zoom: 0.206 },
  boysTriple: { label: 'Boys triple occupancy room', pano: 'CAoSLEFGMVFpcFB6dGMzOW9wMUI1WElKOWFKQTBScmdVVTdtdHdONDA2d2lydDBH', heading: 315.26, pitch: -3.54, zoom: 0.206 },
  girlsSingle: { label: 'Girls single occupancy room', pano: 'CAoSLEFGMVFpcE5qUlU4MUJoVDJGakVSMXRpUXdpR285ZktFSWozSkdYWVV6MzI0', heading: 147.7, pitch: -20.76, zoom: 0.206 },
  girlsDouble: { label: 'Girls double occupancy room', pano: 'CAoSLEFGMVFpcE14SFJ1emhJRlZHVnI2cUpBZXN6ei1rUWZfSjFOalZmX1g2bXEx', heading: 135.14, pitch: -10.84, zoom: 0.206 },
} satisfies Record<string, StreetViewRef & { label: string }>);

/**
 * BMU's official virtual tour, as embedded on bmu.edu.in → Campus life → Virtual tour.
 * The provider (EasyTourz) publishes this embed link for exactly this use; we show it as-is.
 * It has its own Section Menu (Hostel → entrance, rooms, common rooms…).
 */
export const BMU_VIRTUAL_TOUR = Object.freeze({
  embedUrl: 'https://www.easytourz.com/BT-EmabedTour/all/414ae73dd0666de8',
  sourcePage: 'https://www.bmu.edu.in/campus-life/virtual-tour/',
  /** A second tour on BMU's page; its host refuses to be embedded, so it can only open in a new tab. */
  alternateUrl: 'https://www.immersivetourz.com/bmu/',
});

const EASYTOURZ_EMBED = /^https:\/\/www\.easytourz\.com\/BT-EmabedTour\/[A-Za-z0-9]+\/[A-Za-z0-9]+$/;

/** A provider-hosted virtual tour shown in an iframe (not an image file). */
export const isTourEmbed = (url: string | null | undefined): url is string => isStreetViewEmbed(url) || (!!url && EASYTOURZ_EMBED.test(url));

/** EasyTourz embed link, or the <iframe> code containing it. Only the exact embed format is accepted. */
export function parseEasyTourzInput(input: string): string | null {
  const text = input.trim();
  const src = /src="([^"]+)"/.exec(text)?.[1] ?? text;
  const url = src.replace(/^http:\/\//, 'https://').replace(/^https:\/\/easytourz\.com/, 'https://www.easytourz.com').split(/[?#]/)[0];
  return EASYTOURZ_EMBED.test(url) ? url : null;
}

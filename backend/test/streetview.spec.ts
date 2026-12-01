import { BMU_HOSTEL_SCENES, BMU_VIRTUAL_TOUR, isStreetViewEmbed, isTourEmbed, parseEasyTourzInput, parseStreetViewInput, streetViewEmbedUrl } from '@haas/shared';

const PANO = BMU_HOSTEL_SCENES.boysDouble.pano;

describe('Google 360° link parsing', () => {
  it('reads a Google Maps photo-sphere link (heading, tilt, field of view)', () => {
    const ref = parseStreetViewInput(`https://www.google.com/maps/@28.2468,76.8132,3a,90y,120.5h,80t/data=!3m8!1e1!3m6!1s${PANO}!2e10!7i8704!8i4352`);
    expect(ref).toEqual({ pano: PANO, heading: 120.5, pitch: -10, zoom: 0, lat: 28.2468, lng: 76.8132 });
  });

  it('reads Google embed URLs and pasted <iframe> embed code', () => {
    const url = streetViewEmbedUrl(BMU_HOSTEL_SCENES.girlsDouble);
    expect(isStreetViewEmbed(url)).toBe(true);
    expect(parseStreetViewInput(url)).toMatchObject({ pano: BMU_HOSTEL_SCENES.girlsDouble.pano, heading: 135.14, pitch: -10.84 });
    expect(parseStreetViewInput(`<iframe src="${url}" width="600" height="450" style="border:0;" allowfullscreen=""></iframe>`)?.pano).toBe(BMU_HOSTEL_SCENES.girlsDouble.pano);
  });

  it('accepts a bare panorama id', () => {
    expect(parseStreetViewInput(PANO)).toEqual({ pano: PANO, heading: 0, pitch: 0, zoom: 0 });
  });

  it.each(['hello', 'https://example.com/pano.jpg', 'https://www.google.com/maps/place/BML+Munjal+University', '<script>alert(1)</script>'])('rejects %s', (bad) => {
    expect(parseStreetViewInput(bad)).toBeNull();
  });

  it('keeps the location (Google needs a real one) and defaults to the BMU campus', () => {
    expect(streetViewEmbedUrl({ pano: PANO, heading: 0, pitch: 0, zoom: 0 })).toContain('!1d28.2468!2d76.8132!');
    const there = streetViewEmbedUrl({ pano: PANO, heading: 0, pitch: 0, zoom: 0, lat: 12.97, lng: 77.59 });
    expect(parseStreetViewInput(there)).toMatchObject({ lat: 12.97, lng: 77.59 });
  });

  it('only ever produces Google embed URLs (nothing user-controlled ends up as the src host)', () => {
    const url = streetViewEmbedUrl({ pano: PANO, heading: 1, pitch: 2, zoom: 0.5 });
    expect(url.startsWith('https://www.google.com/maps/embed?pb=')).toBe(true);
    expect(isStreetViewEmbed('https://evil.example/maps/embed?pb=')).toBe(false);
  });

  it('accepts only the exact EasyTourz embed format (BMU official tour)', () => {
    expect(parseEasyTourzInput(BMU_VIRTUAL_TOUR.embedUrl)).toBe(BMU_VIRTUAL_TOUR.embedUrl);
    expect(parseEasyTourzInput(`<iframe style="border:0" src="${BMU_VIRTUAL_TOUR.embedUrl}" allowfullscreen></iframe>`)).toBe(BMU_VIRTUAL_TOUR.embedUrl);
    expect(isTourEmbed(BMU_VIRTUAL_TOUR.embedUrl)).toBe(true);
    for (const bad of ['https://www.easytourz.com/evil/page', 'https://easytourz.com.evil.example/BT-EmabedTour/all/x', 'javascript:alert(1)', 'https://www.easytourz.com/BT-EmabedTour/all/414ae73dd0666de8/../x']) {
      expect(parseEasyTourzInput(bad)).toBeNull();
    }
  });
});

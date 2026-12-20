import {
  globalPxToLonLat,
  lonLatToGlobalPx,
  lonLatToImagePx,
  metersPerPixel,
  tileRange,
} from './tile-math.js';

describe('tile-math', () => {
  it('maps lon/lat to global pixels at zoom 1', () => {
    expect(lonLatToGlobalPx([0, 0], 1)).toEqual([256, 256]);
  });

  it('computes meters per pixel', () => {
    expect(metersPerPixel(0, 0)).toBeCloseTo(156543.03392, 3);
    expect(metersPerPixel(37.5, 19)).toBeCloseTo(0.2369, 3);
  });

  it('round-trips lon/lat through global pixels', () => {
    const [lon, lat] = globalPxToLonLat(lonLatToGlobalPx([127.11, 37.518], 19), 19);
    expect(lon).toBeCloseTo(127.11, 6);
    expect(lat).toBeCloseTo(37.518, 6);
  });

  it('returns the tile range covering a bbox', () => {
    expect(tileRange({ minLon: -1, minLat: -1, maxLon: 1, maxLat: 1 }, 1)).toEqual({
      xMin: 0,
      xMax: 1,
      yMin: 0,
      yMax: 1,
    });
  });

  it('converts lon/lat to image pixels relative to the image origin', () => {
    expect(
      lonLatToImagePx([0, 0], { zoom: 1, originX: 200, originY: 200, width: 100, height: 100, mPerPx: 1 }),
    ).toEqual([56, 56]);
  });
});

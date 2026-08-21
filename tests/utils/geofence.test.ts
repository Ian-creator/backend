import { describe, expect, it } from 'vitest';
import { OFFICE_LOCATION, calculateDistance, isWithinOffice } from '../../src/utils/geofence';

describe('calculateDistance', () => {
  it('returns zero for identical coordinates', () => {
    expect(calculateDistance(0.3476, 32.5825, 0.3476, 32.5825)).toBe(0);
  });

  it('is symmetric', () => {
    const forward = calculateDistance(0.3476, 32.5825, 0.35, 32.59);
    const backward = calculateDistance(0.35, 32.59, 0.3476, 32.5825);
    expect(forward).toBeCloseTo(backward, 6);
  });

  it('measures one degree of latitude as roughly 111 km', () => {
    const distance = calculateDistance(0, 0, 1, 0);
    expect(distance).toBeGreaterThan(110_000);
    expect(distance).toBeLessThan(112_000);
  });

  it('measures half of the earth circumference between antipodal points', () => {
    const distance = calculateDistance(0, 0, 0, 180);
    expect(distance).toBeCloseTo(Math.PI * 6371e3, 0);
  });

  it('handles negative (southern/western) coordinates', () => {
    const distance = calculateDistance(-1, -1, 1, 1);
    expect(distance).toBeGreaterThan(0);
    expect(distance).toBeCloseTo(calculateDistance(1, 1, -1, -1), 6);
  });
});

describe('isWithinOffice', () => {
  it('accepts the exact office location', () => {
    expect(isWithinOffice(OFFICE_LOCATION.lat, OFFICE_LOCATION.lon)).toBe(true);
  });

  it('accepts a point just inside the radius', () => {
    // ~55 m north of the office
    const lat = OFFICE_LOCATION.lat + 0.0005;
    expect(calculateDistance(lat, OFFICE_LOCATION.lon, OFFICE_LOCATION.lat, OFFICE_LOCATION.lon))
      .toBeLessThan(OFFICE_LOCATION.radius);
    expect(isWithinOffice(lat, OFFICE_LOCATION.lon)).toBe(true);
  });

  it('rejects a point outside the radius', () => {
    // ~1.1 km north of the office
    expect(isWithinOffice(OFFICE_LOCATION.lat + 0.01, OFFICE_LOCATION.lon)).toBe(false);
  });

  it('rejects a far away location', () => {
    expect(isWithinOffice(51.5074, -0.1278)).toBe(false);
  });

  it('treats the boundary distance as inside (inclusive radius)', () => {
    const distanceAtBoundary = OFFICE_LOCATION.radius;
    // Derive a latitude offset that lands (very close to) exactly on the radius.
    const metresPerDegreeLat = calculateDistance(
      OFFICE_LOCATION.lat,
      OFFICE_LOCATION.lon,
      OFFICE_LOCATION.lat + 1,
      OFFICE_LOCATION.lon
    );
    const lat = OFFICE_LOCATION.lat + (distanceAtBoundary / metresPerDegreeLat) * 0.999;
    expect(isWithinOffice(lat, OFFICE_LOCATION.lon)).toBe(true);
  });
});

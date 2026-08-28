// Meeus/NOAA solar coordinates, computed locally from UTC (no orbital feed).
// https://gml.noaa.gov/grad/solcalc/calcdetails.html
const RAD = Math.PI / 180;
const sin = degrees => Math.sin(degrees * RAD);
const cos = degrees => Math.cos(degrees * RAD);
export const GREY_LINE_DEFAULTS = Object.freeze({ greyLine: true, nightVisibility: 'balanced' });
export const NIGHT_VISIBILITY = Object.freeze({ contrast: 0.50, balanced: 0.68, bright: 0.80 });
export const wrapLongitude = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;

export function solarPosition(at = Date.now()) {
  const ms = Number(new Date(at));
  if (!Number.isFinite(ms)) throw new Error('Invalid solar date');
  const jd = ms / 86400000 + 2440587.5, t = (jd - 2451545) / 36525;
  const meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const anomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const center = sin(anomaly) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + sin(2 * anomaly) * (0.019993 - 0.000101 * t) + sin(3 * anomaly) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const apparentLongitude = meanLongitude + center - 0.00569 - 0.00478 * sin(omega);
  const obliquity = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * cos(omega);
  const latitude = Math.asin(sin(obliquity) * sin(apparentLongitude)) / RAD;
  const y = Math.tan(obliquity * RAD / 2) ** 2;
  const equationMinutes = 4 / RAD * (y * sin(2 * meanLongitude) - 2 * eccentricity * sin(anomaly)
    + 4 * eccentricity * y * sin(anomaly) * cos(2 * meanLongitude)
    - 0.5 * y * y * sin(4 * meanLongitude) - 1.25 * eccentricity ** 2 * sin(2 * anomaly));
  const utcMinutes = ((ms % 86400000) + 86400000) % 86400000 / 60000;
  const longitude = wrapLongitude(180 - (utcMinutes + equationMinutes) / 4);
  const direction = [cos(latitude) * cos(longitude), cos(latitude) * sin(longitude), sin(latitude)];
  return { at: ms, latitude, longitude, direction, equationMinutes };
}

export function solarAltitude(latitude, longitude, sun) {
  const dot = cos(latitude) * cos(longitude) * sun.direction[0]
    + cos(latitude) * sin(longitude) * sun.direction[1] + sin(latitude) * sun.direction[2];
  return Math.asin(Math.max(-1, Math.min(1, dot))) / RAD;
}

// Keep these transitions identical to the GLSL. The geometry is astronomical;
// brightness is deliberately lifted for a readable map, NOT photometric night.
export function greyLineBrightness(altitude, floor = NIGHT_VISIBILITY.balanced) {
  const smooth = (a, b) => { const x = Math.max(0, Math.min(1, (altitude - a) / (b - a))); return x * x * (3 - 2 * x); };
  return floor + (1 - floor) * (0.15 * smooth(-18, -12) + 0.25 * smooth(-12, -6) + 0.60 * smooth(-6, 0));
}

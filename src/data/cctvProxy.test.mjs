import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CCTV_FRAME_FETCH_TIMEOUT_MS,
  fetchCctvImageFromUpstream,
  isPublicCdotHlsUrl,
  normalizeCdotCameraSources,
} from '../../vite.config.js';

test('COtrip camera normalizer keeps public live HLS views at official coordinates', () => {
  const sources = normalizeCdotCameraSources({
    features: [
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-104.868179, 39.412086] },
        properties: {
          id: 11170,
          public: true,
          name: 'I-25 MP 184.20 NB at Founders Pkwy/Meadows Pkwy',
          cameraOwner: 'Colorado DOT',
          location: { cityReference: 'in Castle Rock' },
          views: [{
            name: 'I-25 MP 184.20 NB at Founders Pkwy/Meadows Pkwy',
            type: 'WMP',
            url: 'https://publicstreamer2.cotrip.org:443/rtplive/025N18420CAM1RP1/playlist.m3u8',
            videoPreviewUrl: 'https://cocam.carsprogram.org/Snapshots/025N18420CAM1RP1.flv.png',
            broken: false,
          }],
        },
      },
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [-104.99, 39.7] },
        properties: {
          id: 9,
          public: true,
          views: [{ type: 'STILL_IMAGE', url: 'https://cocam.carsprogram.org/frame.jpg' }],
        },
      },
    ],
  });

  assert.equal(sources.length, 1);
  assert.deepEqual(sources[0], {
    id: 'cdot-11170',
    name: 'I-25 MP 184.20 NB at Founders Pkwy/Meadows Pkwy',
    city: 'Castle Rock',
    cityId: '',
    provider: 'Colorado DOT / COtrip',
    lat: 39.412086,
    lon: -104.868179,
    headingDeg: 0,
    headingConfidence: 'high',
    pitchDeg: -18,
    fovDeg: 58,
    rangeM: 420,
    mountHeightM: 11,
    groundElevationM: 0,
    feedType: 'hls',
    url: 'https://publicstreamer2.cotrip.org:443/rtplive/025N18420CAM1RP1/playlist.m3u8',
    snapshotUrl: 'https://cocam.carsprogram.org/Snapshots/025N18420CAM1RP1.flv.png',
    sourceKind: 'cdot-cotrip-live',
    license: 'Public COtrip traffic camera stream; current conditions only; no archive',
  });
});

test('direct browser HLS allowlist accepts only official HTTPS COtrip streamers', () => {
  assert.equal(isPublicCdotHlsUrl('https://publicstreamer1.cotrip.org/rtplive/test/playlist.m3u8'), true);
  assert.equal(isPublicCdotHlsUrl('http://publicstreamer1.cotrip.org/rtplive/test/playlist.m3u8'), false);
  assert.equal(isPublicCdotHlsUrl('https://evil.example/playlist.m3u8'), false);
  assert.equal(isPublicCdotHlsUrl('https://publicstreamer1.cotrip.org/frame.jpg'), false);
});

test('CCTV upstream frame fetch supplies a bounded abort signal', async () => {
  let observedSignal = null;
  const startedAt = Date.now();
  const result = await fetchCctvImageFromUpstream('https://example.com/frame.jpg', {
    timeoutMs: 20,
    fetchImpl: (_url, options) => new Promise((_resolve, reject) => {
      observedSignal = options.signal;
      options.signal.addEventListener('abort', () => reject(options.signal.reason), { once: true });
    }),
  });

  assert.equal(result, null);
  assert.ok(observedSignal instanceof AbortSignal);
  assert.equal(observedSignal.aborted, true);
  assert.ok(Date.now() - startedAt < 500, 'test timeout should settle promptly');
  assert.ok(CCTV_FRAME_FETCH_TIMEOUT_MS < 10_000, 'production timeout must beat the active refresh cadence');
});

test('CCTV upstream frame fetch returns a valid image response', async () => {
  const result = await fetchCctvImageFromUpstream('https://example.com/frame.jpg', {
    timeoutMs: 100,
    fetchImpl: async () => new Response(Uint8Array.from([1, 2, 3]), {
      status: 200,
      headers: { 'Content-Type': 'image/jpeg' },
    }),
  });

  assert.equal(result?.ok, true);
  assert.equal(result?.contentType, 'image/jpeg');
  assert.deepEqual(result?.body, Buffer.from([1, 2, 3]));
});

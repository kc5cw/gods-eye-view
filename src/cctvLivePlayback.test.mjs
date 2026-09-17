import test from 'node:test';
import assert from 'node:assert/strict';
import { attachCctvLivePlayback } from './cctvLivePlayback.js';

function makeVideo({ nativeHls = false } = {}) {
  const listeners = new Map();
  return {
    src: '',
    played: 0,
    paused: 0,
    loaded: 0,
    canPlayType: () => (nativeHls ? 'maybe' : ''),
    addEventListener(type, callback) { listeners.set(type, callback); },
    removeEventListener(type) { listeners.delete(type); },
    removeAttribute(name) { if (name === 'src') this.src = ''; },
    load() { this.loaded += 1; },
    play() { this.played += 1; return Promise.resolve(); },
    pause() { this.paused += 1; },
    fire(type) { listeners.get(type)?.(); },
  };
}

test('CCTV live playback uses native HLS when the browser supports it', () => {
  const video = makeVideo({ nativeHls: true });
  let ready = 0;
  const controller = attachCctvLivePlayback(video, {
    mediaUrl: 'https://publicstreamer1.cotrip.org/live/playlist.m3u8',
    feedType: 'hls',
    onReady: () => { ready += 1; },
  });
  assert.equal(controller.kind, 'native-hls');
  assert.match(video.src, /playlist\.m3u8$/);
  video.fire('loadedmetadata');
  assert.equal(ready, 1);
  controller.destroy();
  assert.equal(video.src, '');
});

test('CCTV live playback uses hls.js and destroys its instance', () => {
  class FakeHls {
    static Events = { MANIFEST_PARSED: 'manifest', ERROR: 'error' };
    static isSupported() { return true; }
    constructor() { FakeHls.instance = this; this.handlers = new Map(); }
    on(type, callback) { this.handlers.set(type, callback); }
    loadSource(url) { this.url = url; }
    attachMedia(video) { this.video = video; }
    destroy() { this.destroyed = true; }
  }
  const video = makeVideo();
  let ready = 0;
  const controller = attachCctvLivePlayback(video, {
    mediaUrl: 'https://publicstreamer2.cotrip.org/live/playlist.m3u8',
    feedType: 'hls',
    HlsCtor: FakeHls,
    onReady: () => { ready += 1; },
  });

  assert.equal(controller.kind, 'hls.js');
  assert.equal(FakeHls.instance.video, video);
  FakeHls.instance.handlers.get('manifest')();
  assert.equal(ready, 1);
  controller.destroy();
  assert.equal(FakeHls.instance.destroyed, true);
});


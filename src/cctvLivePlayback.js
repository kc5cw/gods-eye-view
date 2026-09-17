import Hls from 'hls.js';

const HLS_MIME = 'application/vnd.apple.mpegurl';

/** Safely request playback without surfacing autoplay-policy rejections. */
function requestPlay(video) {
  const result = video?.play?.();
  result?.catch?.(() => {});
}

/**
 * Attach a CCTV media URL to a video element. Safari uses native HLS; Chrome,
 * Edge, and Firefox use hls.js. The returned controller owns all resources.
 *
 * @param {HTMLVideoElement|Object} video
 * @param {{mediaUrl:string,feedType:string,onReady?:Function,onError?:Function,HlsCtor?:Object}} options
 * @returns {{kind:string,destroy:Function}|null}
 */
export function attachCctvLivePlayback(video, {
  mediaUrl,
  feedType,
  onReady = () => {},
  onError = () => {},
  HlsCtor = Hls,
} = {}) {
  const url = String(mediaUrl || '').trim();
  if (!video || !url) {
    onError('No live stream URL is available.');
    return null;
  }

  const normalizedType = String(feedType || '').toLowerCase();
  const isHls = normalizedType === 'hls' || /\.m3u8(?:$|[?#])/i.test(url);
  const canPlayNativeHls = isHls && Boolean(video.canPlayType?.(HLS_MIME));

  const clearVideo = () => {
    try { video.pause?.(); } catch { /* no-op */ }
    video.removeAttribute?.('src');
    try { video.load?.(); } catch { /* no-op */ }
  };

  if (!isHls || canPlayNativeHls) {
    const handleReady = () => {
      onReady();
      requestPlay(video);
    };
    const handleError = () => onError('The live camera stream could not be played.');
    video.addEventListener?.('loadedmetadata', handleReady, { once: true });
    video.addEventListener?.('error', handleError, { once: true });
    video.src = url;
    video.load?.();
    requestPlay(video);
    return {
      kind: canPlayNativeHls ? 'native-hls' : 'native-video',
      destroy() {
        video.removeEventListener?.('loadedmetadata', handleReady);
        video.removeEventListener?.('error', handleError);
        clearVideo();
      },
    };
  }

  if (!HlsCtor?.isSupported?.()) {
    onError('This browser does not support HLS live video.');
    return null;
  }

  const hls = new HlsCtor({
    enableWorker: true,
    lowLatencyMode: true,
    backBufferLength: 30,
    maxBufferLength: 30,
  });
  let destroyed = false;
  hls.on(HlsCtor.Events.MANIFEST_PARSED, () => {
    if (destroyed) return;
    onReady();
    requestPlay(video);
  });
  hls.on(HlsCtor.Events.ERROR, (_event, data) => {
    if (!destroyed && data?.fatal) onError('The live camera stream disconnected.');
  });
  hls.loadSource(url);
  hls.attachMedia(video);

  return {
    kind: 'hls.js',
    destroy() {
      if (destroyed) return;
      destroyed = true;
      hls.destroy();
      clearVideo();
    },
  };
}


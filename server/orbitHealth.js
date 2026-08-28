// Connectivity probe only: HEAD of the public origin, never a GP/TLE download.
// Shared across browser clients; a site rejection pauses checks for two hours.
export function createOrbitHealth({ fetcher = (...args) => fetch(...args), now = Date.now } = {}) {
  let value = null, flight = null, nextAt = 0;
  return async function health() {
    if (value && now() < nextAt) return value;
    if (flight) return flight;
    flight = (async () => {
      const checkedAt = now();
      nextAt = checkedAt + 5 * 60_000;
      try {
        const response = await fetcher('https://celestrak.org/', {
          method: 'HEAD', signal: AbortSignal.timeout(5000),
          headers: { 'User-Agent': 'gods-eye-view/source-reachability (+https://github.com/bilawalsidhu/gods-eye-view)' },
        });
        if (!response.ok) {
          if ([403, 404, 429].includes(response.status)) nextAt = checkedAt + 2 * 3600_000;
          throw new Error(`CelesTrak reachability check HTTP ${response.status}`);
        }
        value = { reachable: true, checkedAt, nextCheckAt: nextAt };
      } catch (error) {
        value = { reachable: false, checkedAt, nextCheckAt: nextAt, error: 'Orbital-source reachability check failed. Internet, DNS, TLS, firewall, source outage or a timed-out/blocked probe may be responsible; this does not prove the whole Internet is offline.' };
      }
      return value;
    })();
    try { return await flight; } finally { flight = null; }
  };
}

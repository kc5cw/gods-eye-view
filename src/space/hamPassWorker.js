import { predictHamPasses } from './hamPassMath.js';
self.onmessage = event => {
  try { self.postMessage({ result: predictHamPasses(event.data.catalog, event.data.observer, event.data.options) }); }
  catch (error) { self.postMessage({ error: error.message }); }
};

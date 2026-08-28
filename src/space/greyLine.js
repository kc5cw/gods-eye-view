import * as Cesium from 'cesium';
import { GREY_LINE_DEFAULTS, NIGHT_VISIBILITY, solarPosition, wrapLongitude } from './greyLineMath.js';
import { getSatelliteTime } from './satelliteTime.js';

const instances = new WeakMap();
export function getGreyLine(viewer) {
  if (!instances.has(viewer)) instances.set(viewer, new GreyLine(viewer));
  return instances.get(viewer);
}

// Depth reconstruction shades both the Google 3D tile globe and ordinary
// imagery/terrain. globe.enableLighting alone cannot affect the former.
export const GREY_LINE_SHADER = `
uniform sampler2D colorTexture;
uniform sampler2D depthTexture;
uniform vec3 sunDirection;
uniform float nightFloor;
uniform bool terrainGlobe;
in vec2 v_textureCoordinates;
void main() {
    vec4 color = texture(colorTexture, v_textureCoordinates);
    out_FragColor = color;
    vec3 world;
    if (terrainGlobe) {
        // With depthTestAgainstTerrain off, Cesium replaces terrain depth with
        // a depth plane. Intersect the viewing ray with WGS84 instead. Avoid
        // czm_globeDepthTexture: it is undefined on Google-only startup frames.
        vec4 eyeRay = czm_inverseProjection * vec4(v_textureCoordinates * 2.0 - 1.0, -1.0, 1.0);
        vec3 ray = normalize((czm_inverseView * vec4(eyeRay.xyz / eyeRay.w, 0.0)).xyz);
        vec3 origin = czm_viewerPositionWC;
        vec3 radii = vec3(6378137.0, 6378137.0, 6356752.314245);
        vec3 o = origin / radii, d = ray / radii;
        float a = dot(d, d), b = dot(o, d), c = dot(o, o) - 1.0;
        float discriminant = b * b - a * c;
        if (discriminant < 0.0) return;
        float distanceToSurface = (-b - sqrt(discriminant)) / a;
        if (distanceToSurface < 0.0) return;
        world = origin + distanceToSurface * ray;
    } else {
        float depth = texture(depthTexture, v_textureCoordinates).r;
        if (depth <= 0.0 || depth >= 1.0) return;
        // The vec2 overload reverses logarithmic depth exactly once.
        vec4 eye = czm_windowToEyeCoordinates(gl_FragCoord.xy, depth);
        world = (czm_inverseView * vec4(eye.xyz / eye.w, 1.0)).xyz;
    }
    vec3 scaled = world / vec3(6378137.0, 6378137.0, 6356752.314245);
    // Leave the sky and orbital objects untouched; retain surface features.
    if (length(scaled) > 1.01 || length(scaled) < 0.98) return;
    vec3 normal = normalize(world * vec3(1.0, 1.0, 1.006739496742));
    float altitude = degrees(asin(clamp(dot(normal, sunDirection), -1.0, 1.0)));
    float daylight = 0.15 * smoothstep(-18.0, -12.0, altitude)
                   + 0.25 * smoothstep(-12.0, -6.0, altitude)
                   + 0.60 * smoothstep(-6.0, 0.0, altitude);
    float brightness = mix(nightFloor, 1.0, daylight);
    out_FragColor = vec4(color.rgb * brightness, color.a);
}`;

export class GreyLine {
  constructor(viewer) {
    this.viewer = viewer;
    this.options = { ...GREY_LINE_DEFAULTS };
    this.visible = false;
    this.clock = getSatelliteTime(viewer);
    this.unwatchTime = this.clock.subscribe(() => { if (this.visible && this.options.greyLine) this.update(); });
    this.sun = solarPosition();
    this.sunVector = new Cesium.Cartesian3(...this.sun.direction);
    this.onVisibility = () => { if (this.visible && globalThis.document?.visibilityState !== 'hidden') this.update(); };
  }
  configure(options) {
    if (typeof options.greyLine === 'boolean') this.options.greyLine = options.greyLine;
    if (Object.hasOwn(NIGHT_VISIBILITY, options.nightVisibility)) this.options.nightVisibility = options.nightVisibility;
    this.sync();
  }
  setVisible(visible) { this.visible = visible; this.sync(); }
  sync() {
    const active = this.visible && this.options.greyLine;
    if (active && !this.stage) {
      this.stage = this.viewer.scene.postProcessStages.add(new Cesium.PostProcessStage({
        name: 'hamGreyLine', fragmentShader: GREY_LINE_SHADER,
        uniforms: {
          sunDirection: () => this.sunVector,
          nightFloor: () => NIGHT_VISIBILITY[this.options.nightVisibility],
          terrainGlobe: () => !!this.viewer.scene.globe?.show,
        },
      }));
    }
    if (this.stage) this.stage.enabled = active;
    clearInterval(this.timer); this.timer = null;
    globalThis.document?.removeEventListener('visibilitychange', this.onVisibility);
    if (active) {
      this.timer = setInterval(() => this.update(), 15_000);
      this.timer.unref?.();
      globalThis.document?.addEventListener('visibilitychange', this.onVisibility);
    }
    this.update();
  }
  update(at = this.clock.selection ? this.clock.now() : Date.now()) {
    // Real UTC by default; follow the explicitly labeled orbital preview clock.
    this.sun = solarPosition(at);
    Cesium.Cartesian3.fromArray(this.sun.direction, 0, this.sunVector);
    this.viewer.scene.requestRender();
    this.onChange?.(this.sun);
  }
  view(side) {
    this.update();
    const longitude = wrapLongitude(this.sun.longitude + (side === 'dawn' ? -90 : 90));
    this.viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(longitude, 0, 20_000_000),
      orientation: { heading: 0, pitch: -Math.PI / 2, roll: 0 }, duration: 1.5,
    });
  }
  destroy() {
    this.setVisible(false);
    this.unwatchTime?.();
    if (this.stage) this.viewer.scene.postProcessStages.remove(this.stage);
    this.stage = null; this.onChange = null;
    instances.delete(this.viewer);
  }
}

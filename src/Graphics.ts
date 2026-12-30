/** Graphics presets. Rendering reads them; the simulation must not. */
import data from '../data/graphics-presets.json';

export type PresetName = 'low' | 'medium' | 'high';
export interface ShadowQuality { mapSize: number; halfSize_m: number; softness: number }
export interface AirfieldQuality {
  detail: boolean; trees: number; treesNear: number; treesNearDistance_m: number;
  /** For each kind, the distance up to which each level of detail is drawn. 0 = level not used. */
  lod_m: { vehicle: number[]; crew: number[]; aircraft: number[]; prop: number[] };
}
export interface TerrainQuality {
  /** A terrain square is split while it is closer than this many times its size. */
  splitFactor: number;
  /** Two layers of moving waves instead of one; sun glitter on the sea. */
  waves: boolean; glitter: boolean;
  /** Glitter of a low sun and of the moon as well, where `glitter` is off. */
  lowSunGlint: boolean; anisotropy: number;
}
export interface ScatterQuality { treeCell_m: number; treeRadius_m: number; treesPerCell: number; houseRadius_m: number; housesPerCell: number }
export interface LandscapeQuality { viewDistance_m: number; roadRadius_m: number; terrain: Omit<TerrainQuality, 'anisotropy'>; scatter: ScatterQuality }
/** What the weather may cost. The weather itself is the same on every preset. */
export interface WeatherQuality {
  /** Relief of the top of a closed layer: rings and sectors round the camera. */
  deck: { rings: number; sectors: number };
  /** Single clouds: pictures per cloud, up to which distance they are heaps, and how far the last ones stand. */
  heaps: { puffs: number; puffReach_m: number; reach_m: number };
  /** Streaks of falling rain round the camera. */
  rainStreaks: number;
  /** Drops on the canopy: 1 = one size and drawn shading, 2 = two sizes, 3 = they also bend the picture behind them. */
  canopy: 1 | 2 | 3;
  /** Lamps and lit windows are mirrored in wet concrete. */
  reflections: boolean;
  /** Side branches of a bolt. */
  boltBranches: number;
}
/** The target of the intercept: full model, simpler model and flame, and lamps up to these distances. 0 = level not used. */
export interface IntruderQuality { full_m: number; reach_m: number; lamps_m: number; smoke: SmokeQuality }
/** Smoke and fire: puffs in all, puffs of an explosion, and how finely they are drawn: 0 = plain, 1 = billows, 2 = finer ones. */
export interface SmokeQuality { puffs: number; burst: number; detail: 0 | 1 | 2 }
/** Missiles, on the aircraft and in flight: full model and simpler model up to these distances; smoke of the motor. */
/** The cannon's burst: every n-th light of the stream is drawn, in so many layers, and the muzzle flash in so many. */
export interface BurstQuality { every: number; layers: number; flash: number }
export interface WeaponQuality { full_m: number; reach_m: number; smoke: SmokeQuality; burst: BurstQuality }
/** The repeater screen in the cockpit: width of its picture in pixels, and how often it is drawn anew. */
export interface ScreenQuality { width: number; rate_hz: number }
/** Photographs of the debrief: width in pixels, 16:9. */
export interface PhotoQuality { width: number }
export interface GraphicsPreset {
  /** 0 x 0 = the size of the window. `shrinkToWindow`: never larger than the window, same aspect ratio. */
  render: { width: number; height: number; shrinkToWindow?: boolean; antialias: boolean; anisotropy: number };
  shadows: ShadowQuality | null;
  airfield: AirfieldQuality;
  landscape: LandscapeQuality;
  /** Stars in the sky; lights of towns and villages on the whole map. */
  lights: { stars: number; townLights: number };
  weather: WeatherQuality;
  intruder: IntruderQuality;
  weapons: WeaponQuality;
  radarScreen: ScreenQuality;
  photo: PhotoQuality;
  budget: { triangles: number; drawCalls: number; airfieldTriangles: number; airfieldDrawCalls: number; landscapeTriangles: number; landscapeDrawCalls: number };
}
export const PRESET_NAMES: readonly PresetName[] = ['low', 'medium', 'high'];
const KEY = 'graphicsPreset';

export function isPresetName(v: unknown): v is PresetName {
  return typeof v === 'string' && (PRESET_NAMES as readonly string[]).includes(v);
}
export function preset(name: PresetName): GraphicsPreset {
  return (data.presets as Record<PresetName, GraphicsPreset>)[name];
}
/** Size of the picture in pixels for a window of this size. The page scales it to fit. */
export function renderSize(p: GraphicsPreset, windowWidth: number, windowHeight: number): { width: number; height: number } {
  const { width, height, shrinkToWindow } = p.render;
  const px = (v: number): number => Math.max(2, Math.round(v));
  if (!width || !height) return { width: px(windowWidth), height: px(windowHeight) };
  const k = shrinkToWindow ? Math.min(1, windowWidth / width, windowHeight / height) : 1;
  return { width: px(width * k), height: px(height * k) };
}
/** The stored choice, or Low if there is none, it is unknown or storage is blocked. */
export function loadPresetName(storage?: Pick<Storage, 'getItem'>): PresetName {
  try {
    const v = (storage ?? localStorage).getItem(KEY);
    return isPresetName(v) ? v : (data.default as PresetName);
  } catch { return data.default as PresetName; }
}
/** Store the choice. The caller then reloads the page: antialiasing can only be set at start. */
export function savePresetName(name: PresetName, storage?: Pick<Storage, 'setItem'>): boolean {
  try { (storage ?? localStorage).setItem(KEY, name); return true; } catch { return false; }
}

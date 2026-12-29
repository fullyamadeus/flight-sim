import type { ClickKind } from '../data/cockpit';
import { AircraftAudio } from './AircraftAudio';
import { WeatherAudio } from './WeatherAudio';
import { SOUNDS, WEATHER_SOUNDS, fetchRadioClip, fetchSound, fetchWeatherSound } from './files';
import type { WeatherSoundState } from './weatherMix';
import type { Shot, SoundState } from './mix';
import { RadioPlayer } from '../radio/RadioPlayer';
import type { Spoken } from '../radio/RadioChannel';
import { VOLUMES, type SoundSettings } from './settings';
import { warningTone } from './warningTone';
import { blast, blastMix } from './blast';
import { launch, type LaunchTimes } from './launch';
import { GSH301 } from '../data/cannon';
import { rattle } from './rattle';
import { radarTone } from './radarTones';
import type { WeaponTone } from '../weapons/WeaponSystem';

/** A held knob clicks at most this often, per second. */
export const KNOB_CLICKS = 14;
/** The game starts without sound if loading takes longer, s; the sound joins in when it is ready. */
const LOAD_PATIENCE = 8;
/** After a volume was changed the paused mix is heard for this long, ms. */
const PREVIEW = 1000;
/** Loudness of the weather behind the main menu, against a flight. */
const MENU_LEVEL = 0.4;

/** Lets every click through except knob clicks that follow each other too closely. */
export class ClickLimiter {
  private lastKnob = -Infinity;

  /** `now` in s. */
  allow(kind: ClickKind, now: number): boolean {
    if (kind !== 'knob') return true;
    if (now - this.lastKnob < 1 / KNOB_CLICKS) return false;
    this.lastKnob = now;
    return true;
  }
}

/**
 * The game's one audio context, the aircraft's sounds and those of the weather. Sound is never
 * needed to play: if the browser has none, every call here does nothing.
 */
export class GameAudio {
  readonly player: AircraftAudio | null;
  readonly weather: WeatherAudio | null;
  readonly radio: RadioPlayer | null;
  private speech = false;
  private readonly limiter = new ClickLimiter();
  private paused = false;
  private previewUntil = 0;
  /** Launches that are still heard; each stops when called. */
  private roars: (() => void)[] = [];
  /** Stops the cannon; null while it is silent. */
  private burst: (() => void) | null = null;

  constructor(settings: Readonly<SoundSettings>) {
    let player: AircraftAudio | null = null;
    try {
      player = new AircraftAudio(new AudioContext(), SOUNDS);
    } catch (e) {
      console.warn('No sound', e);
    }
    this.player = player;
    this.weather = player && new WeatherAudio(player.ctx, player.output, WEATHER_SOUNDS);
    this.radio = player && new RadioPlayer(player.ctx, player.buses.voice, player.buses.warnings);
    this.apply(settings);
  }

  /** Resolves when the sounds are ready, or when the game should no longer wait for them. Never rejects. `progress`: 0..1. */
  async load(progress: (part: number) => void = () => {}): Promise<void> {
    let files = 0;
    const all = Object.keys(SOUNDS).length + Object.keys(WEATHER_SOUNDS).length + RadioPlayer.files.length, one = (): void => progress(++files / all);
    const loaded = Promise.all([this.player?.load(fetchSound, one), this.weather?.load(fetchWeatherSound, one), this.radio?.load(fetchRadioClip, one)]).catch((e: unknown) => console.warn('No sound', e));
    await Promise.race([loaded, new Promise((r) => setTimeout(r, LOAD_PATIENCE * 1000))]);
  }

  /** From every click and key press: browsers keep sound off until the first one. */
  unlock(): void {
    this.player?.unlock();
  }

  apply(s: Readonly<SoundSettings>): void {
    for (const k of VOLUMES) {
      if (k !== 'weather') this.player?.setVolume(k, s[k]);
      if (k === 'weather' || k === 'master') this.weather?.setVolume(k, s[k]);
    }
  }

  /** The first frame of a flight. */
  start(): void {
    if (this.weather) this.weather.level = 1;
    this.weather?.start();
    this.player?.start();
  }

  /** Back to the menu: every sound of the aircraft stops, and only the weather goes on, softly. */
  menu(): void {
    this.previewUntil = 0;
    this.updateRadio(null);
    this.quietLaunch();
    this.player?.stop();
    this.weather?.stop(); // no thunder of the last flight
    if (this.weather) this.weather.level = MENU_LEVEL;
    this.weather?.start();
  }

  /** How many sounds of the aircraft play now, silent loops included. */
  get playing(): number {
    return this.player?.playing ?? 0;
  }

  /** A sound setting changed: in a paused flight its sound, which stands still, is heard for a moment. */
  preview(now = performance.now()): void {
    this.previewUntil = now + PREVIEW;
  }

  previewing(now = performance.now()): boolean {
    return now < this.previewUntil;
  }

  setPaused(p: boolean): void {
    if (p === this.paused) return;
    this.paused = p;
    this.player?.setPaused(p);
    this.weather?.setPaused(p);
    this.radio?.setPaused(p);
  }

  /** Once per rendered frame: what is said now. */
  updateRadio(s: Spoken | null): void {
    this.radio?.update(s);
    const speech = s !== null;
    if (speech === this.speech) return;
    this.speech = speech;
    this.player?.speech(speech);
    this.weather?.speech(speech);
  }

  /** Once per rendered frame. */
  update(s: SoundState): void {
    this.player?.update(s);
  }

  /** Once per rendered frame, in a flight and in the menu. */
  updateWeather(s: WeatherSoundState): void {
    this.weather?.update(s);
  }

  thunder(distance: number, above: number, s: WeatherSoundState): void {
    this.weather?.thunder(distance, above, s);
  }

  shot(s: Shot): void {
    this.player?.shot(s);
  }

  click(kind: ClickKind, pan: number, back: boolean): void {
    if (this.limiter.allow(kind, performance.now() / 1000)) this.player?.click(kind, pan, back);
  }

  radar(t: WeaponTone): void {
    if (this.player?.ctx.state === 'running') radarTone(this.player.ctx, this.player.buses.warnings, t);
  }

  /** The sound of a hit, from this far away, m. */
  blast(distance: number, interior: boolean): void {
    if (this.player?.ctx.state === 'running') blast(this.player.ctx, this.player.buses.cockpit, blastMix(distance, interior));
  }

  /** A missile leaves the aircraft. */
  launch(t: LaunchTimes, interior: boolean): void {
    if (this.player?.ctx.state !== 'running') return;
    this.roars = [...this.roars.slice(-1), launch(this.player.ctx, this.player.buses.cockpit, t, interior)];
  }

  quietLaunch(): void {
    for (const stop of this.roars) stop();
    this.roars = [];
    this.cannon(false, true);
  }

  /** The cannon begins or stops. */
  cannon(on: boolean, interior: boolean): void {
    this.burst?.();
    this.burst = on && this.player?.ctx.state === 'running' ? rattle(this.player.ctx, this.player.buses.cockpit, GSH301.rate_rpm, interior) : null;
  }

  warning(): void {
    if (this.player?.ctx.state !== 'running') return;
    warningTone(this.player.ctx, this.player.buses.warnings);
    this.weather?.giveWay();
  }
}

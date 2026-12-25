import { Action, DEFAULT_BINDINGS, FlightAction, AppAction, isAppAction } from './bindings';

/**
 * Keyboard state by action. The DOM listeners call keyDown/keyUp; tests call
 * the same methods, so a scripted flight uses exactly the player's path.
 *
 * - held(a): key currently down
 * - takePressed(a): true once per physical press (auto-repeat ignored),
 *   consumed by the next simulation step
 * - App actions (camera, pause, ...) go to `onAppAction` immediately.
 */
export class Keyboard {
  private readonly down = new Set<FlightAction>();
  private readonly pressed = new Set<FlightAction>();
  onAppAction: (a: AppAction) => void = () => {};

  constructor(private readonly bindings: Record<string, Action> = DEFAULT_BINDINGS) {}

  /** Returns true if the key is bound (the caller should preventDefault). */
  keyDown(code: string, repeat = false, ctrl = false): boolean {
    if (ctrl) return false; // never act on Ctrl combinations
    const a = this.bindings[code];
    if (!a) return false;
    if (isAppAction(a)) {
      if (!repeat) this.onAppAction(a);
      return true;
    }
    if (!repeat && !this.down.has(a)) this.pressed.add(a);
    this.down.add(a);
    return true;
  }

  keyUp(code: string): boolean {
    const a = this.bindings[code];
    if (!a || isAppAction(a)) return false;
    this.down.delete(a);
    return true;
  }

  held(a: FlightAction): boolean {
    return this.down.has(a);
  }

  takePressed(a: FlightAction): boolean {
    const p = this.pressed.has(a);
    this.pressed.delete(a);
    return p;
  }

  /** Release everything (window blur, reset). */
  releaseAll(): void {
    this.down.clear();
    this.pressed.clear();
  }

  attach(target: Window): () => void {
    const kd = (e: KeyboardEvent): void => {
      if (this.keyDown(e.code, e.repeat, e.ctrlKey || e.metaKey)) e.preventDefault();
    };
    const ku = (e: KeyboardEvent): void => {
      if (this.keyUp(e.code)) e.preventDefault();
    };
    const blur = (): void => this.releaseAll();
    target.addEventListener('keydown', kd);
    target.addEventListener('keyup', ku);
    target.addEventListener('blur', blur);
    return () => {
      target.removeEventListener('keydown', kd);
      target.removeEventListener('keyup', ku);
      target.removeEventListener('blur', blur);
    };
  }
}

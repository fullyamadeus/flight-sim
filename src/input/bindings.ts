/**
 * Default key bindings, by physical key (KeyboardEvent.code), so they sit in
 * the same place on any layout. No Ctrl combinations: Ctrl+W closes the tab.
 */
export type FlightAction =
  | 'pitchDown'
  | 'pitchUp'
  | 'rollLeft'
  | 'rollRight'
  | 'yawLeft'
  | 'yawRight'
  | 'throttleUp'
  | 'throttleDown'
  | 'gear'
  | 'flaps'
  | 'airbrake'
  | 'brakes'
  | 'chute'
  | 'trimNoseDown'
  | 'trimNoseUp';

export type AppAction = 'camera' | 'mouseStick' | 'pause' | 'reset' | 'help' | 'menu';

export type Action = FlightAction | AppAction;

export const DEFAULT_BINDINGS: Record<string, Action> = {
  KeyW: 'pitchDown',
  KeyS: 'pitchUp',
  KeyA: 'rollLeft',
  KeyD: 'rollRight',
  KeyQ: 'yawLeft',
  KeyE: 'yawRight',
  KeyR: 'throttleUp',
  KeyF: 'throttleDown',
  KeyG: 'gear',
  KeyV: 'flaps',
  KeyB: 'airbrake',
  Space: 'brakes',
  KeyX: 'chute',
  BracketLeft: 'trimNoseDown',
  BracketRight: 'trimNoseUp',
  KeyC: 'camera',
  KeyM: 'mouseStick',
  KeyP: 'pause',
  Backspace: 'reset',
  KeyH: 'help',
  Escape: 'menu',
};

const APP_ACTIONS = new Set<Action>(['camera', 'mouseStick', 'pause', 'reset', 'help', 'menu']);

export function isAppAction(a: Action): a is AppAction {
  return APP_ACTIONS.has(a);
}

/** For the controls screen: key label for each action. */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  return { Space: 'Space', BracketLeft: '[', BracketRight: ']', Backspace: 'Backspace', Escape: 'Esc' }[code] ?? code;
}

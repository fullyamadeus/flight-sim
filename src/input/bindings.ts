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
  | 'trimNoseUp'
  | 'idleLatch'
  | 'canopy'
  | 'lights'
  | 'navLights'
  | 'radar'
  | 'radarLock'
  | 'fire'
  | 'cannon';

export type AppAction =
  | 'camera'
  | 'mouseStick'
  | 'pause'
  | 'reset'
  | 'help'
  | 'menu'
  | 'kneeboard'
  | 'crew'
  | 'info'
  | 'viewCentre'
  | 'zoom'
  | 'hideStick'
  | 'freeCursor'
  | 'mouseLook'
  | 'lookLeft'
  | 'lookRight'
  | 'lookUp'
  | 'lookDown';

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
  End: 'idleLatch',
  KeyO: 'canopy',
  KeyL: 'lights',
  KeyN: 'navLights',
  Backquote: 'radar',
  Tab: 'radarLock',
  Enter: 'fire',
  Quote: 'cannon',
  KeyK: 'kneeboard',
  Backslash: 'crew',
  KeyI: 'info',
  KeyY: 'viewCentre',
  KeyZ: 'zoom',
  KeyJ: 'hideStick',
  KeyU: 'freeCursor',
  KeyT: 'mouseLook',
  ArrowLeft: 'lookLeft',
  ArrowRight: 'lookRight',
  ArrowUp: 'lookUp',
  ArrowDown: 'lookDown',
};

const APP_ACTIONS = new Set<Action>([
  'camera', 'mouseStick', 'pause', 'reset', 'help', 'menu', 'kneeboard', 'crew', 'info', 'viewCentre', 'zoom', 'hideStick', 'freeCursor', 'mouseLook',
  'lookLeft', 'lookRight', 'lookUp', 'lookDown',
]);

export function isAppAction(a: Action): a is AppAction {
  return APP_ACTIONS.has(a);
}

/** For the controls screen: key label for each action. */
export function keyLabel(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  return { Backquote: '`', Quote: "'", Tab: 'Tab', Enter: 'Enter', Space: 'Space', BracketLeft: '[', BracketRight: ']', Backspace: 'Backspace', Escape: 'Esc', Backslash: '\\', End: 'End', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓' }[code] ?? code;
}

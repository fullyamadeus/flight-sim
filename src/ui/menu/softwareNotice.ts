import { button, element } from './MenuShell';

/** Names under which browsers draw without the graphics chip. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render/i;
const CLOSED = 'mig29.softwareNoticeClosed';

export function drawsInSoftware(gpu: string): boolean {
  return SOFTWARE.test(gpu);
}

/** A message for the main menu if the browser draws in software, else null. Not under test scripts, which steer the browser. */
export function softwareNotice(gpu: string, scripted: boolean, store: Storage | null): HTMLElement | null {
  if (scripted || !drawsInSoftware(gpu) || store?.getItem(CLOSED)) return null;
  const e = element('div', 'notice', `
    <h2>Hardware acceleration is off</h2>
    <p>The browser draws this game without your graphics chip, so it will be very slow.</p>
    <p><b>Chrome, Edge, Brave:</b> Settings → System → “Use graphics acceleration when available” on, then restart the browser.<br>
    <b>Firefox:</b> Settings → General → Performance → “Use recommended performance settings” on, then restart.</p>
    <p>If it is on already, update the graphics driver.</p>`);
  e.append(button('Close', () => {
    e.remove();
    try { store?.setItem(CLOSED, '1'); } catch { /* storage is blocked: it comes back with the next page */ }
  }));
  return e;
}

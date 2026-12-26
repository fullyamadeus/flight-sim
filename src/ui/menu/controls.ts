/** The controls screen, shown by both menus and with H. */
const row = (k: string, v: string): string => `<tr><td class="k">${k}</td><td>${v}</td></tr>`;

export const CONTROLS_HTML = `
<div class="cols">
<table>
<tr><th colspan="2">Flight</th></tr>
${row('W / S', 'Stick forward / back (nose down / up)')}
${row('A / D', 'Roll left / right')}
${row('Q / E', 'Rudder and nosewheel steering')}
${row('R / F', 'Throttle up / down. The lever stops at MIL (100 %).<br>Release and press R again for afterburner; hold R for more.<br>F stops at minimum afterburner; press again to cancel it.')}
${row('[ / ]', 'Pitch trim nose down / nose up')}
${row('M', 'Mouse as stick on / off: the mouse moves the stick, which stays where you leave it (small ring)')}
${row('T (hold)', 'Look around with the mouse while it is the stick')}
<tr><th colspan="2">Systems</th></tr>
${row('G', 'Landing gear up / down (not on the ground)')}
${row('V', 'Flaps: up → take-off → landing → up')}
${row('B', 'Airbrake in / out (not with the gear down)')}
${row('Space', 'Wheel brakes (hold)')}
${row('X', 'Brake chute: release; press again to jettison')}
${row('End', 'Throttle idle latch: STOP ↔ IDLE (only with the lever at idle)')}
${row('O', 'Canopy handle: open → closed → closed and locked')}
${row('L', 'Landing / taxi lights: off → taxi → landing. They sit on the gear legs: dark with the gear up')}
${row('N', 'Position lights on / off (red left, green right, white tail)')}
<tr><th colspan="2">Cockpit</th></tr>
${row('Mouse', 'Look around. The dot in the centre is the pointer: names and clicks act on the control under it')}
${row('Left click', 'Next position, or press a button (held while the mouse button is down)')}
${row('Right click', 'Previous position')}
${row('Click on a knob', 'Turn it up (left) or down (right); hold to keep turning, Shift: ×10')}
${row('Wheel', 'Zoom')}
${row('U · middle click', 'Release the cursor for the kneeboard and the crew menu; the flight goes on. Click in the view to look around again')}
${row('Z · Y', 'Zoom in / out · centre the view')}
${row('J', 'Hide / show the control stick, which covers part of the panel. It still flies')}
${row('K', 'Kneeboard checklist (RU / EN, highlight of the next control, skip)')}
${row('\\', 'Ground crew: ground power, chocks (keys 1-4)')}
${row('I', 'Info overlay: status, controls and text warnings')}
</table>
<table>
<tr><th colspan="2">Simulator</th></tr>
${row('C', 'Cockpit / chase camera')}
${row('P', 'Pause')}
${row('Backspace', 'Reset to the last start')}
${row('H', 'This screen')}
${row('Esc', 'Pause menu: resume, restart, settings, main menu. In the menus: one step back')}
<tr><th colspan="2">Main menu</th></tr>
${row('Left drag · wheel', 'Turn round the aircraft · zoom')}
${row('Right drag', 'Move the point looked at along the aircraft')}
<tr><th colspan="2">Gamepad (standard layout)</th></tr>
${row('Left stick', 'Pitch and roll')}
${row('Right stick ↔', 'Rudder')}
${row('RT / LT', 'Throttle up / down')}
${row('A · B · X · Y', 'Brakes · airbrake · flaps · gear')}
${row('LB · RB', 'Chute · camera')}
${row('D-pad ↑ / ↓', 'Trim nose down / up')}
${row('Start', 'Pause')}
<tr><th colspan="2">Joystick</th></tr>
${row('Axes 1-4', 'Roll, pitch, twist rudder, throttle (used once moved; top 15 % = afterburner)')}
${row('Buttons 1-8', 'Brakes, gear, flaps, airbrake, trim down, trim up, chute, camera')}
</table>
</div>
<h2>Cold start</h2>
<p>The default start in the Sandbox is cold and dark on the stand, in front of an open shelter. Open the kneeboard (<b>K</b>): with highlighting on, amber corners
mark the next control. Put the centre dot on any control for its Russian and English names. The start “Engines running” begins there, ready to taxi.</p>
<h2>First flight</h2>
<ol>
<li>From the start “Runway 07” you are lined up with the engines at idle and flaps at take-off. Hold <b>Space</b>, hold <b>R</b> until 100 %, then release Space.</li>
<li>At 230–250 km/h hold <b>S</b> gently to raise the nose to 8–10°. The aircraft lifts off at 260–280 km/h.</li>
<li>Above 10 m: <b>G</b> gear up. Above 100 m: <b>V</b> twice for flaps up. Climb at about 500 km/h.</li>
<li>Use <b>[ ]</b> to trim so it holds attitude with the stick released.</li>
<li>To land: slow below 400 km/h, gear down, flaps to landing, fly a shallow approach at 320–340 km/h,
flare at 6–9 m, touch down at about 260 km/h, nose no higher than 13° AOA. Then <b>F</b> to idle, <b>X</b> chute, and <b>Space</b> below 210 km/h.</li>
</ol>`;

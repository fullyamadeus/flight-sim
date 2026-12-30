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
<tr><th colspan="2">Guidance to the target (Missions)</th></tr>
${row('▽ and · 077°', 'Heading ordered by the command post, on the tape at the top of the HUD. » or «: turn that way')}
${row('Above V and H', 'Speed (km/h) and height (m) ordered; ▲ more, ▼ less, = right')}
${row('Д', 'Distance to the target, km')}
<tr><th colspan="2">Radar, missiles and cannon (flights with weapons)</th></tr>
${row('`', 'Radar on the air / silent. It needs the ACS switch and 1.5 min to warm up, and works only in the air. In the Missions the cues then lead you to 3 km behind the target')}
${row('Tab', 'Lock the target (1-4 s). Pressed before the mark is there, it waits for it: ЗАХВАТ ?. With a lock: release')}
${row('Enter', 'Fire. One missile for each press; needs the ACS and WEAPON switches and, in the Missions, a lock. In the Sandbox it flies straight ahead')}
${row("' (hold)", 'Warning burst of the cannon, the key right of the semicolon. Needs the ACS and WEAPON switches, only in the air. П on the HUD: rounds left, 150 in all')}
${row('ОБЗОР · ЗАХВАТ · АТАКА', 'Radar searches · is locking · holds the target. ЭКВ: silent. ПРОГРЕВ: warming up, s')}
${row('ПР', 'Launch permitted: 2-18 km. БЛИЗКО: too close. ДАЛЕКО: too far. ПУСТО: no missile left. The number with s: seconds to impact after a launch')}
<tr><th colspan="2">Cockpit</th></tr>
${row('Mouse', 'Look around. The dot in the centre is the pointer: names and clicks act on the control under it')}
${row('Left click', 'Next position, or press a button (held while the mouse button is down)')}
${row('Right click', 'Previous position')}
${row('Click on a knob', 'Turn it up (left) or down (right); hold to keep turning, Shift: ×10')}
${row('Wheel', 'Zoom')}
${row('U · middle click', 'Release the cursor for the kneeboard and the radio menu; the flight goes on. Click in the view to look around again')}
${row('Z · Y', 'Zoom in / out · centre the view')}
${row('J', 'Hide / show the control stick, which covers part of the panel. It still flies')}
${row('K', 'Kneeboard checklist (RU / EN, highlight of the next control, skip)')}
${row('\\', 'Radio: ground crew and tower (number keys, or a click with the cursor free). The row the checklist asks for is marked')}
${row('I', 'Info overlay: status, controls and text warnings')}
</table>
<table>
<tr><th colspan="2">Simulator</th></tr>
${row('C', 'Cockpit / chase camera')}
${row('P', 'Pause')}
${row('Backspace', 'Restart from the last start; asks first, except after a crash')}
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
<h2>Radio</h2>
<p><b>\\</b> opens the radio menu. You speak Russian, ground control answers; the subtitles are in Settings. The checklist (<b>K</b>) tells you when each call is due:
radio check, engine start, taxi, take-off, landing. None of them is required. Without them the aircraft works just the same, and the controller only remarks on a take-off
or landing without clearance. The tower needs the <b>RADIO</b> switch; the ground crew hears you without it. Your call sign is 521, theirs is Yantar.</p>
<p><b>Request talk-down</b> (in the air, up to 120 km out) brings you down in cloud and at night. The controller watches you on the landing radar and leads you to runway 07 by voice: fly the heading and height
he gives. On the glide path he says every few seconds how far it is, how many metres you are left or right of the course, and above or below the glide path. Sink at about 4 m/s at 330 km/h and correct from there.
About 1 km before the runway he stops, and you land by eye. If it does not work he sends you around and starts again. The same row of the menu ends it.</p>
<p><b>The night intercept:</b> from the contact with the target on, the radio menu also has your reports to the command post Granit. Only the report that is due can be chosen. The checklist page “Intercept” leads through the stages.</p>
<h2>Finding the way home</h2>
<p>The large compass instrument left of the stick (HSI) knows the way to the Damgarten beacon beside the runway. No tuning is needed.</p>
<ol>
<li>The <b>thin needle</b> points to the airfield. Turn until it points straight up, at the white mark: you now fly towards Damgarten.</li>
<li>The <b>counter</b> at its top left shows the distance in <b>km</b>. A striped flag over it means no reception: climb. At 1,000 m it reaches about 145 km, at 5,000 m the limit of 250 km.</li>
<li>The <b>double-barred arrow</b> is the course you set. It starts at 071°, the direction of runway 07.</li>
<li>To land on 07, fly to a point about 15 km west-south-west of the field, at 500–600 m. Turn to 071°, so that the arrow points straight up.</li>
<li>Needle left of the arrow: the runway is to your left, so steer a little left; needle right: steer right. Needle and arrow together: you are lined up. From 10 km you see the runway lights.</li>
</ol>
<h2>Dusk and night</h2>
<p><b>L</b> switches taxi and landing light, <b>N</b> the position lights. Three knobs set the light in the cockpit: INSTRUMENT LIGHTS, FLOOD LIGHTS and LAMP BRIGHTNESS.
A cold start in the dark begins with everything off; the checklist (<b>K</b>) then has extra steps for the lights.</p>
<h2>Weather</h2>
<p>The wind comes from the right of runway 07, about 40° off its direction, stronger with height. On approach point the nose a few degrees into the wind and let the aircraft
drift along the centre line; just before touchdown straighten it with <b>Q</b> / <b>E</b>. On a wet runway braking takes about half as far again: use the chute (<b>X</b>).
In cloud fly by the instruments: horizon, speed, height and vertical speed. In rain and storm the airfield lights are on by day too. A storm is meant to be really difficult.</p>
<h2>First flight</h2>
<ol>
<li>From the start “Runway 07” you are lined up with the engines at idle and flaps at take-off. Hold <b>Space</b>, hold <b>R</b> until 100 %, then release Space.</li>
<li>At 230–250 km/h hold <b>S</b> gently to raise the nose to 8–10°. The aircraft lifts off at 260–280 km/h.</li>
<li>Above 10 m: <b>G</b> gear up. Above 100 m: <b>V</b> twice for flaps up. Climb at about 500 km/h.</li>
<li>Use <b>[ ]</b> to trim so it holds attitude with the stick released.</li>
<li>To land: slow below 400 km/h, gear down, flaps to landing, fly a shallow approach at 320–340 km/h,
flare at 6–9 m, touch down at about 260 km/h, nose no higher than 13° AOA. Then <b>F</b> to idle, <b>X</b> chute, and <b>Space</b> below 210 km/h.</li>
</ol>`;

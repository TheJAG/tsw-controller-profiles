// DB BR 140 in 1970s condition (Old Earth Games, Neckartalbahn: Heidelberg – Neckarelz, set in 1974), 2026-12-20.
// Not the DTG BR 140 (mk140.js): this one is built on the BR 194 / ÖBB 1020 base (mk194.js, mk1020.js) with its own desk.
// Two cabs with _F / _B nodes (the brake key's twin is BrakeKey_R); GetActiveCab answers true/true and IS_GetActiveCab
// fails, so the F cab is wired by name and apply_side.js is not called.
// From the capture and the API probes (tools/captures/RVM_ELE_DBB_BR140_C_lever_probe.txt):
// - Fahrschalter PowerController_F: a plain handwheel, 29 taps stored k/28, one set goes anywhere, but it only turns with the
//   Richtungsschalter in Forward. "PowerController_F (E94Controller)" is a dead leftover of the base: never map it.
// - Richtungsschalter MasterSwitch_F: Reverse 0 / Off 0.33 / Neutral 0.66 / Forward 1, locked above Fahrstufe 0.
// - Führerbremsventil TrainBrake_F: locked until BrakeKey_F is 0 (loads 1 = Locked). Filling Impulse 0 is a spring (held only
//   with Interacting), Release/Running 0.1, Neutral 0.27 (loads there), Lap never stores, service 0.41..0.49 continuous, then
//   notches 0.535 / 0.58 / 0.62 / 0.67 / 0.71 / 0.755 / 0.80, Full Service 0.84, Emergency 1 (0.92 and up); one gate per set
//   on the way down. A set between two notches snaps to the nearer one, at most 0.025 away.
// - Zusatzbremse LocoBrakeValve_F: Release 0 / Hold 0.5 store; Apply 0.5..1 is a spring that holds only with Interacting.
// - PantographSwitch_F and MainCircuitBreaker_F are springs where a plain set of 1 lowers the pantograph / trips the breaker,
//   so they stay in the cab.
const { load, save, writeManual, pakClasses, set, pair, mom, tog, key } = require('./lib');
const { f, dlc, p } = load('store.steampowered.com/app/4714940');
p.rail_class_information = pakClasses(/^RVM_ELE_DBB_BR140$/);

const SIG = ['SignalLight_Linke_F (Lever)', 'SignalLight_Ober_F (Lever)', 'SignalLight_Rechte_F (Lever)'];
const RED = ['RotLeuchteLinke_F (Lever)', 'RotLeuchteRicht_F (Lever)'];
// LightingSwitch_F: Off 0 / Half 0.5 / Full 1; signal and red lamp switches 0 / 1; TailLampRear 0 / 1.
const lights = (sw, front, red, tail) => [set('LightingSwitch_F (IrregularLever)', sw), ...SIG.map(n => set(n, front)), ...RED.map(n => set(n, red)), set('TailLampRear', tail)];
const wipers = v => [set('Wiper_FL (IrregularLever)', v), set('Wiper_FR (IrregularLever)', v)];

p.controls = [
  { name: 'SpeedbrakeLever', description: 'Richtungsschalter MasterSwitch_F (Reverse 0 / Off 0.33 / Neutral 0.66 / Forward 1), inverted: Forward at the far end. It only moves at Fahrstufe 0',
    assignments: [{ type: 'direct_control', controls: 'MasterSwitch_F (IrregularLever)', input_value: { min: 0, max: 1, steps: [0, 0.33, 0.66, 1], invert: true } }] },
  { name: 'LeftThrottle', description: 'Fahrschalter handwheel PowerController_F, 29 taps (0..28, stored k/28), more taps = push away (inverted). It only turns with the Richtungsschalter in Forward. Taps 0..3 have their own wide bands so a departure in tap 1 or 2 is easy to select (the BR 103 layout): 0 at raw 1 ±0.045, 1 at 0.905 ±0.03, 2 at 0.84 ±0.03 (FLX detent), 3 at 0.775 ±0.03; taps 3..28 continuous from raw 0.72 to 0.02 (the game snaps to k/28 itself), 28 at 0 ±0.02',
    assignments: [{ type: 'direct_control', controls: 'PowerController_F', input_value: { min: 0, max: 1, steps: [0, 0.0358, 0.0715, 0.1072, null, 1], invert: true,
      step_thresholds: [{ threshold: 1, threshold_tolerance: 0.045 }, { threshold: 0.905, threshold_tolerance: 0.03 }, { threshold: 0.84, threshold_tolerance: 0.03 }, { threshold: 0.775, threshold_tolerance: 0.03 }, { threshold: 0.72, threshold_end: 0.02, threshold_tolerance: 0 }, { threshold: 0, threshold_tolerance: 0.02 }] } }] },
  { name: 'RightThrottle', description: 'Führerbremsventil TrainBrake_F (Filling impulse 0 / Running 0.1 / Neutral 0.27 / service from 0.41, continuous to 0.49 and then eight notches / Full service 0.84 / Emergency 1), plain: Filling impulse at the far end, Emergency nearest. Filling impulse 0 ±0.04, Running 0.1 ±0.035, Neutral 0.2 ±0.035, minimum service 0.31 ±0.035 (idle detent), free service zone raw 0.39..0.805 (the game snaps to its notches; the CL detent lands on notch 0.755), Full service 0.845 ±0.035 (FLX detent), Emergency 1 ±0.05. Filling impulse is a spring position the game only keeps while the value is held, so the assignment holds its value; the valve moves one gate per set and the held re-sends walk it through. Needs the brake key in (PARK BRK up)',
    assignments: [{ type: 'direct_control', controls: 'TrainBrake_F (IrregularLever)', hold: true, input_value: { min: 0, max: 1, steps: [0, 0.1, 0.27, 0.41, null, 0.84, 1],
      step_thresholds: [{ threshold: 0, threshold_tolerance: 0.04 }, { threshold: 0.1, threshold_tolerance: 0.035 }, { threshold: 0.2, threshold_tolerance: 0.035 }, { threshold: 0.31, threshold_tolerance: 0.035 }, { threshold: 0.39, threshold_end: 0.805, threshold_tolerance: 0 }, { threshold: 0.845, threshold_tolerance: 0.035 }, { threshold: 1, threshold_tolerance: 0.05 }] } }] },
  { name: 'FlapLever', description: 'Zusatzbremse LocoBrakeValve_F (Release 0 / Hold 0.5 / Apply continuous 0.5..1), plain: Release at the far end, full Apply nearest: Release 0 ±0.12, Hold 0.3 ±0.12, Apply zone raw 0.5..0.955, full 1 ±0.04. Apply is a spring position the game drops back to Hold unless the value is held (API probe: Interacting + value keeps it applied), so the assignment holds its value',
    assignments: [{ type: 'direct_control', controls: 'LocoBrakeValve_F', hold: true, input_value: { min: 0, max: 1, steps: [0, 0.5, null, 1],
      step_thresholds: [{ threshold: 0, threshold_tolerance: 0.12 }, { threshold: 0.3, threshold_tolerance: 0.12 }, { threshold: 0.5, threshold_end: 0.955, threshold_tolerance: 0 }, { threshold: 1, threshold_tolerance: 0.04 }] } }] },
  { name: 'ParkingBrake', description: 'Brake key BrakeKey_F (Unlocked 0 / Locked 1; loads Locked, and the Führerbremsventil only moves with it at 0) and master key MasterKeySwitch_F (Unlocked 1 / Locked 0; loads Locked, no effect found in the probe): PARK BRK up = keys in',
    assignments: [pair('BrakeKey_F (Lever)', 0, 1), pair('MasterKeySwitch_F (Lever)', 1, 0)] },
  key('GearLever', 'SiFa reset', 'Q'),
  mom('LeftThrottleButton', 'Sand, all axles (Sanders_F lever: One axle 0 / Off 0.5 / All axles 1)', 'Sanders_F (IrregularLever)', 1, 0.5),
  mom('RightThrottleButton', 'Whistle (Whistle_F spring lever 0..1)', 'Whistle_F (Lever)', 1, 0),
  mom('LeftEngineOn', 'Indusi Frei (Indusi_Release_F spring lever)', 'Indusi_Release_F', 1, 0.5),
  mom('RightEngineOn', 'Indusi Wachsam (Indusi_Acknowledge_F spring lever)', 'Indusi_Acknowledge_F', 1, 0.5),
  key('RudderTrimLeft', 'Doors | Left', 'y'),
  key('RudderTrimRight', 'Doors | Right', 'u'),
  mom('RoundAuxButton', 'Indusi Befehl (Indusi_Override_F spring lever)', 'Indusi_Override_F', 1, 0.5),
  tog('LeftAuxButton', 'SiFa on / off (Sifa_StateSetter push button, Normal 1 / Isolated 0; it drives the isolating valve, MCB and Störschalter). Lit = on. The loco loads with the SiFa isolated', 'Sifa_StateSetter', 1, 0),
  tog('RightAuxButton', 'Indusi on / off (Indusi_Schalter push button, On 1 / Off 0). Lit = on. The loco loads with it off; the mode selector stays in the cab', 'Indusi_Schalter', 1, 0),
  { name: 'RotaryCrank', description: 'Wipers stop (both screens)', assignments: wipers(0) },
  { name: 'RotaryIgnStart', description: 'Wipers run (both screens)', assignments: wipers(1) },
  { name: 'AutoBrake0', description: 'Lights | Off', assignments: lights(0, 0, 0, 0) },
  { name: 'AutoBrake1', description: 'Lights | Front: three lamps, half brightness', assignments: lights(0.5, 1, 0, 0) },
  { name: 'AutoBrake2', description: 'Lights | Front: three lamps, full', assignments: lights(1, 1, 0, 0) },
  { name: 'AutoBrake3', description: 'Lights | Front three lamps, rear tail lamp', assignments: lights(1, 1, 0, 1) },
  { name: 'AutoBrake4', description: 'Lights | Red lamps at this end (tail)', assignments: lights(1, 0, 1, 0) },
];
save(f, p);

writeManual({
  name: 'tsw-br-140-1970s-oeg-thejag', title: 'BR 140 (1970s)', eyebrow: 'Deutsche Bundesbahn · Old Earth Games · TCA Quadrant Airbus',
  profileName: p.name, developer: 'Old Earth Games', route: 'Neckartalbahn: Heidelberg – Neckarelz',
  colors: { navy: '#3a3d4d', blue: '#ec0016', red: '#ec0016', paper: '#f6f4f4' },
  logos: [{ file: '../../assets/logo-db-grey.png', alt: 'Deutsche Bundesbahn' }, { file: '../../assets/logo-oeg-dbgrey.svg', alt: 'Old Earth Games' }],
  dlc, credit: '© TheJAG', cab: { file: '../../assets/br-140-1970s-cab.jpg', height: 196, position: '50% 50%' }, schematicHeight: 540,
  controls: {
    speedbrake: { name: 'Richtungsschalter', notches: ['Forward', 'Neutral', 'Off', 'Reverse'], start: 2 },
    leftThrottle: { name: 'Fahrschalter (taps)', continuous: true, notches: ['28', null, null, null, null, null, '3', '2', '1', '0'], start: 9 },
    rightThrottle: { name: 'Führerbremsventil', continuous: true, notches: ['Filling impulse', 'Running', 'Neutral', 'Min. service', null, 'Full service', 'Emergency'], start: 5 },
    flap: { name: 'Zusatzbremse', continuous: true, notches: ['Release', 'Hold', null, 'Apply'], start: 1 },
    leftThrottleButton: { name: 'Sand' }, rightThrottleButton: { name: 'Whistle' }, gearLever: { name: 'SiFa reset' },
    autoBrk: { name: 'Lights', positions: [{ short: '0', desc: '–' }, { short: 'BTV', desc: 'Off' }, { short: 'LO', desc: 'Front 3 half' }, { short: '2', desc: 'Front 3 full' }, { short: '3', desc: 'Front 3 + tail' }, { short: 'HI', desc: 'Red (tail)' }], start: 1 },
    eng1: { name: 'Indusi Frei', start: true }, eng2: { name: 'Indusi Wachsam', start: true },
    leftAux: { name: 'SiFa on / off' }, rightAux: { name: 'Indusi on / off' },
    modeSwitch: { name: 'Wipers', left: 'stop', right: 'run' }, roundAux: { name: 'Indusi Befehl' }, rudTrim: { name: 'Doors L / R' },
    parkBrk: { name: 'Brake key + master key', flat: 'out', up: 'in' } },
  setup: ['PARK BRK up: keys in (the brake valve is locked without its key)',
    'Pantograph and Hauptschalter in the cab; a service loads with both on',
    'SiFa and Indusi on (aux squares; both load off), Indusi mode in the cab',
    'Lights to Front 3 full',
    'Zusatzbremse at Hold, Führerbremsventil at Full service',
    'Open doors (RUD TRIM)'],
  depart: ['Close doors, check the signal and the Indusi',
    'Richtungsschalter to Forward (only at tap 0; the wheel needs Forward)',
    'Führerbremsventil to Running, Zusatzbremse to Release',
    'Handwheel to tap 1 or 2 to pull away, then up a few taps at a time',
    'SiFa: gear lever. Indusi: ENG switches (Wachsam, Frei)',
    'Brake: handwheel back to 0, Führerbremsventil into the service zone'],
});

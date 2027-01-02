// Writes aircraft/a320neo/*.xml, the flight model of the A320neo, from src/aircraft/a320/data.js
import fs from 'node:fs';
import * as D from '../src/aircraft/a320/data.js';

const IN = 1 / 0.0254, LB = D.KG, dir = new URL('../aircraft/a320neo/', import.meta.url), f = (v, n = 4) => (+v.toFixed(n)).toString();
const loc = ([x, y, z], name) => `<location${name ? ` name="${name}"` : ''} unit="IN"><x>${f(z * IN, 1)}</x><y>${f(x * IN, 1)}</y><z>${f(y * IN, 1)}</z></location>`;
const gear = (name, p, k, c, { steer = 0, brake = 'NONE' } = {}) => `<contact type="BOGEY" name="${name}">${loc(p)}<static_friction>0.60</static_friction><dynamic_friction>0.50</dynamic_friction><rolling_friction>0.014</rolling_friction><spring_coeff unit="LBS/FT">${k}</spring_coeff><damping_coeff unit="LBS/FT/SEC">${c}</damping_coeff><damping_coeff_rebound unit="LBS/FT/SEC">${c * 2}</damping_coeff_rebound><max_steer unit="DEG">${steer}</max_steer><brake_group>${brake}</brake_group><retractable>1</retractable></contact>`;
const hull = (name, p) => `<contact type="STRUCTURE" name="${name}">${loc(p)}<static_friction>0.4</static_friction><dynamic_friction>0.35</dynamic_friction><spring_coeff unit="LBS/FT">200000</spring_coeff><damping_coeff unit="LBS/FT/SEC">40000</damping_coeff></contact>`;
const mirror = ([x, y, z]) => [-x, y, z], M = D.PLACE, ALPHA = [-15, -10, -5, 0, 4, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 24, 27, 32, 45];
const t2 = (row, rows, cols, v, colName = 'fcs/flap-pos-norm') => `<table><independentVar lookup="row">${row}</independentVar><independentVar lookup="column">${colName}</independentVar><tableData>\n      ${cols.map((c) => f(c)).join(' ')}\n${rows.map((r) => `      ${f(r, 4)} ${cols.map((_, i) => f(v(r, i))).join(' ')}`).join('\n')}\n    </tableData></table>`;
const t1 = (row, pairs) => `<table><independentVar lookup="row">${row}</independentVar><tableData>${pairs.map(([a, b]) => `\n      ${f(a)} ${f(b, 5)}`).join('')}\n    </tableData></table>`;
const Q = '<property>aero/qbar-psf</property><property>metrics/Sw-sqft</property>', P = (s) => `<property>${s}</property>`, V = (v) => `<value>${v}</value>`, fn = (name, ...x) => `<function name="aero/force/${name}"><product>${Q}${x.join('')}</product></function>`;
const mom = (name, arm, ...x) => `<function name="aero/moment/${name}"><product>${Q}${P(arm)}${x.join('')}</product></function>`, c = 'metrics/cbarw-ft', b = 'metrics/bw-ft', conf = D.CONF.map((v) => v / 4);
const ki = D.KI, GE = t1('aero/h_b-mac-ft', [[0, 0.52], [0.1, 0.62], [0.2, 0.75], [0.4, 0.88], [0.7, 0.96], [1.1, 1]]);
const pass = (from, to, gain = 1) => `<pure_gain name="${to}"><input>${from}</input><gain>${gain}</gain><output>${to}</output></pure_gain>`;

const xml = `<?xml version="1.0"?>
<fdm_config name="A320neo" version="2.0" release="BETA">
  <fileheader>
    <author>poc-fsim</author><filecreationdate>2027-01-02</filecreationdate><version>1</version>
    <description>Airbus A320-251N, written by tools/make_a320neo.mjs: do not edit by hand</description>
    <note>Weights, sizes and thrust are published; aerodynamic coefficients are estimates tuned on known speeds and attitudes. Not endorsed by the manufacturer. GPL-3.0-or-later.</note>
  </fileheader>
  <metrics>
    <wingarea unit="M2">${D.S}</wingarea><wingspan unit="M">${D.B}</wingspan><chord unit="M">${D.MAC}</chord>
    <htailarea unit="M2">31</htailarea><htailarm unit="M">17</htailarm><vtailarea unit="M2">21.5</vtailarea><vtailarm unit="M">15.5</vtailarm>
    ${loc(M.ac, 'AERORP')}${loc(M.eye, 'EYEPOINT')}${loc(M.cg, 'VRP')}
  </metrics>
  <mass_balance>
    <ixx unit="SLUG*FT2">989000</ixx><iyy unit="SLUG*FT2">2450000</iyy><izz unit="SLUG*FT2">3166000</izz><ixy unit="SLUG*FT2">0</ixy><ixz unit="SLUG*FT2">0</ixz><iyz unit="SLUG*FT2">0</iyz>
    <emptywt unit="LBS">${f(D.MASS.empty * LB, 0)}</emptywt>${loc(M.cg, 'CG')}
    <pointmass name="Cabine avant"><weight unit="LBS">0</weight>${loc([0, M.cg[1], M.cg[2] - 7])}</pointmass>
    <pointmass name="Cabine arriere"><weight unit="LBS">0</weight>${loc([0, M.cg[1], M.cg[2] + 7])}</pointmass>
  </mass_balance>
  <ground_reactions>
    ${gear('NOSE', M.nose, 26000, 4500, { steer: 75 })}
    ${gear('LEFT', mirror(M.main), 80000, 10000, { brake: 'LEFT' })}
    ${gear('RIGHT', M.main, 80000, 10000, { brake: 'RIGHT' })}
    ${hull('TAIL', M.tail)}
    ${hull('ENGINE_L', [-5.75, -3.05, 12.5])}
    ${hull('ENGINE_R', [5.75, -3.05, 12.5])}
    ${hull('TIP_L', [-17.5, 0.6, 20])}
    ${hull('TIP_R', [17.5, 0.6, 20])}
    ${hull('BELLY', [0, -2.3, 16])}
    ${hull('NOSE_HULL', [0, -1.8, 4])}
  </ground_reactions>
  <propulsion>
    ${[-1, 1].map((s, i) => `<engine file="eng_leap1a26"><feed>${i}</feed><thruster file="direct">${loc([s * M.engine[0], M.engine[1], M.engine[2]])}<orient unit="DEG"><roll>0</roll><pitch>0</pitch><yaw>0</yaw></orient></thruster></engine>`).join('\n    ')}
    ${[-1, 1].map((s) => `<tank type="FUEL">${loc([s * 4.5, -0.9, 16.5])}<capacity unit="LBS">${f(9300 * LB, 0)}</capacity><contents unit="LBS">${f(3500 * LB, 0)}</contents></tank>`).join('\n    ')}
  </propulsion>
  <flight_control name="A320neo">
    <channel name="Surfaces">
      <!-- the law is in src/aircraft/a320/fctl.js; here commands become angles -->
      ${pass('fcs/elevator-cmd-norm', 'fcs/elevator-pos-rad', f(30 * Math.PI / 180, 6))}
      ${pass('fcs/aileron-cmd-norm', 'fcs/left-aileron-pos-norm')}
      ${pass('fcs/rudder-cmd-norm', 'fcs/rudder-pos-rad', f(25 * Math.PI / 180, 6))}
      ${pass('fcs/pitch-trim-cmd-norm', 'fcs/stabilizer-pos-rad', f(13.5 * Math.PI / 180, 6))}
      <kinematic name="Slats and flaps"><input>fcs/flap-cmd-norm</input><traverse><setting><position>0</position><time>0</time></setting><setting><position>0.25</position><time>8</time></setting><setting><position>0.375</position><time>5</time></setting><setting><position>0.5</position><time>4</time></setting><setting><position>0.75</position><time>5</time></setting><setting><position>1</position><time>7</time></setting></traverse><output>fcs/flap-pos-norm</output></kinematic>
      <kinematic name="Gear"><input>gear/gear-cmd-norm</input><traverse><setting><position>0</position><time>0</time></setting><setting><position>1</position><time>9</time></setting></traverse><output>gear/gear-pos-norm</output></kinematic>
      <kinematic name="Speedbrake"><input>fcs/speedbrake-cmd-norm</input><traverse><setting><position>0</position><time>0</time></setting><setting><position>1</position><time>1.6</time></setting></traverse><output>fcs/speedbrake-pos-norm</output></kinematic>
      <kinematic name="Ground spoilers"><input>fcs/spoiler-cmd-norm</input><traverse><setting><position>0</position><time>0</time></setting><setting><position>1</position><time>0.9</time></setting></traverse><output>fcs/spoiler-pos-norm</output></kinematic>
    </channel>
  </flight_control>
  <external_reactions><force name="slope" frame="LOCAL" unit="LBS"><location unit="IN"><x>${f(M.cg[2] * IN, 1)}</x><y>0</y><z>${f(M.cg[1] * IN, 1)}</z></location><direction><x>1</x><y>0</y><z>0</z></direction></force></external_reactions>
  <aerodynamics>
    <function name="aero/cl-basic"><product>
    ${t2('aero/alpha-deg', ALPHA, conf, (a, i) => D.lift(a, i))}
    ${t1('velocities/mach', D.MACH)}
    <sum>${V(1)}<product>${V(-0.72)}${P('fcs/spoiler-pos-norm')}</product><product>${V(-0.13)}${P('fcs/speedbrake-pos-norm')}</product></sum>
    </product></function>
    <function name="aero/cl2"><product>${P('aero/cl-basic')}${P('aero/cl-basic')}</product></function>
    <axis name="LIFT">
    ${fn('lift', P('aero/cl-basic'))}
    ${fn('lift-elevator', P('fcs/elevator-pos-rad'), V(D.CL_E))}
    ${fn('lift-stabilizer', P('fcs/stabilizer-pos-rad'), V(D.CL_S))}
    ${fn('lift-pitch-rate', P('velocities/q-aero-rad_sec'), P('aero/ci2vel'), V(7.5))}
    </axis>
    <axis name="DRAG">
    ${fn('drag-zero', t1('fcs/flap-pos-norm', conf.map((v, i) => [v, D.CD0 + D.TABLES.DCD[i]])))}
    ${fn('drag-induced', P('aero/cl2'), t1('fcs/flap-pos-norm', conf.map((v, i) => [v, ki[i]])), GE)}
    ${fn('drag-wave', t1('velocities/mach', D.WAVE))}
    ${fn('drag-stall', t1('aero/alpha-deg', [[-20, 0.3], [-8, 0], [12, 0], [19, 0.05], [24, 0.2], [45, 0.9]]))}
    ${fn('drag-gear', P('gear/gear-pos-norm'), V(D.CD_GEAR))}
    ${fn('drag-speedbrake', P('fcs/speedbrake-pos-norm'), V(D.CD_BRAKE))}
    ${fn('drag-spoilers', P('fcs/spoiler-pos-norm'), V(D.CD_GROUND))}
    ${fn('drag-sideslip', P('aero/mag-beta-rad'), P('aero/mag-beta-rad'), V(0.6))}
    </axis>
    <axis name="SIDE">
    ${fn('side-beta', P('aero/beta-rad'), V(-0.75))}
    ${fn('side-rudder', P('fcs/rudder-pos-rad'), V(0.17))}
    </axis>
    <axis name="ROLL">
    ${mom('roll-beta', b, P('aero/beta-rad'), `<sum>${V(-0.09)}<product>${V(-0.04)}${P('aero/cl-basic')}</product></sum>`)}
    ${mom('roll-p', b, P('aero/bi2vel'), P('velocities/p-aero-rad_sec'), V(-0.45))}
    ${mom('roll-r', b, P('aero/bi2vel'), P('velocities/r-aero-rad_sec'), `<sum>${V(0.06)}<product>${V(0.12)}${P('aero/cl-basic')}</product></sum>`)}
    ${mom('roll-aileron', b, P('fcs/left-aileron-pos-norm'), t1('velocities/mach', [[0, 0.05], [0.5, 0.045], [0.82, 0.03]]))}
    ${mom('roll-rudder', b, P('fcs/rudder-pos-rad'), V(0.02))}
    </axis>
    <axis name="PITCH">
    ${mom('pitch-alpha', c, P('aero/alpha-rad'), V(D.CM_A))}
    ${mom('pitch-flaps', c, t1('fcs/flap-pos-norm', conf.map((v, i) => [v, D.TABLES.DCM[i]])))}
    ${mom('pitch-stabilizer', c, P('fcs/stabilizer-pos-rad'), V(D.CM_S))}
    ${mom('pitch-elevator', c, P('fcs/elevator-pos-rad'), V(D.CM_E))}
    ${mom('pitch-q', c, P('aero/ci2vel'), P('velocities/q-aero-rad_sec'), V(-33))}
    ${mom('pitch-alphadot', c, P('aero/ci2vel'), P('aero/alphadot-rad_sec'), V(-9))}
    ${mom('pitch-spoilers', c, P('fcs/spoiler-pos-norm'), V(0.05))}
    ${mom('pitch-speedbrake', c, P('fcs/speedbrake-pos-norm'), V(0.03))}
    </axis>
    <axis name="YAW">
    ${mom('yaw-beta', b, P('aero/beta-rad'), V(0.13))}
    ${mom('yaw-r', b, P('aero/bi2vel'), P('velocities/r-aero-rad_sec'), V(-0.25))}
    ${mom('yaw-p', b, P('aero/bi2vel'), P('velocities/p-aero-rad_sec'), V(-0.04))}
    ${mom('yaw-rudder', b, P('fcs/rudder-pos-rad'), V(-0.114))}
    </axis>
  </aerodynamics>
</fdm_config>
`;
const engine = `<?xml version="1.0"?>
<turbine_engine name="LEAP-1A26">
  <milthrust unit="LBS">${D.THRUST}</milthrust><bypassratio>11.0</bypassratio><tsfc>0.29</tsfc><bleed>0.02</bleed>
  <idlen1>${D.N1.idle}</idlen1><idlen2>${D.N2.idle}</idlen2><maxn1>${D.N1.max}</maxn1><maxn2>${D.N2.max}</maxn2><augmented>0</augmented><injected>0</injected>
  <function name="IdleThrust">${t2('velocities/mach', D.LAPSE_M, D.LAPSE_H, (m, i) => 0.055 * D.lapse(m, D.LAPSE_H[i]) * (1 - m * 1.15), 'atmosphere/density-altitude')}</function>
  <function name="MilThrust">${t2('velocities/mach', D.LAPSE_M, D.LAPSE_H, (m, i) => D.lapse(m, D.LAPSE_H[i]), 'atmosphere/density-altitude')}</function>
</turbine_engine>
`;
fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(new URL('a320neo.xml', dir), xml); fs.writeFileSync(new URL('eng_leap1a26.xml', dir), engine); fs.writeFileSync(new URL('../aircraft/a320neo/direct.xml', import.meta.url), '<?xml version="1.0"?>\n<direct name="Direct"></direct>\n');
console.log('aircraft/a320neo écrit');

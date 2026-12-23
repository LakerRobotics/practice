// Human window only: keyboard/gamepad -> the same joystick values the scripted robots use, plus cameras and a small readout.
{
    const L = window.lab, W = L.W, keys = new Set(), sr = W.sceneRenderer, stock = sr._cameraControls.update.bind(sr._cameraControls)
    const mine = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight", "KeyC", "Space", "KeyR", "KeyF", "KeyT", "KeyG", "KeyY", "KeyH", "KeyU", "KeyJ", "KeyZ", "KeyX", "KeyE", "KeyQ", "KeyL", "KeyN", "Backspace"]
    let sm = null, view = 0, padPrev = {}, note = "", noteUntil = 0
    const say = (t, secs = 6) => { note = t; noteUntil = performance.now() + secs * 1000; console.log("[launcher] " + t) }
    const running = () => L.match.get().isMatchEnabled()
    const toggle = () => running() ? L.match.get().abort() : (L.match.get().sandboxModeStart(), L.match.start({ name: "FRC Charged Up 2023", autonomousTime: 15, teleopTime: 135, endgameTime: 30 }, true))
    const own = () => L.robots().filter(o => o.isOwnObject)
    const press = { KeyC: () => { view = (view + 1) % 3 }, Space: () => toggle(), KeyL: () => picker.click(), KeyN: () => { const r = own(); if (r.length > 1) drive(r[(r.indexOf(L.robot) + 1) % r.length]) }, Backspace: () => home() }
    addEventListener("keydown", e => { if (!mine.includes(e.code) || e.ctrlKey || e.metaKey || /INPUT|TEXTAREA/.test(e.target.tagName)) return; e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) { keys.add(e.code); press[e.code]?.() } }, true)
    addEventListener("keyup", e => keys.delete(e.code), true); addEventListener("blur", () => keys.clear())
    const k = (...c) => +c.some(x => keys.has(x))
    // One set of controls for every robot: whichever robot you are driving gets it, whatever its drivetrain or number of joints.
    // Controller (standard Xbox-style layout) and on-screen touch sticks. Both add to the keyboard.
    const touch = { lx: 0, ly: 0, rx: 0, hold: new Set() }
    let pad = null, padName = "", aim = null, settle = 0
    const readPad = () => {
        const all = [...navigator.getGamepads()].filter(p => p?.connected && p.axes.length >= 2 && p.buttons.length >= 4)
        const busy = all.find(p => p.buttons.some(b => b.pressed) || p.axes.some(a => Math.abs(a) > 0.5 && Math.abs(a) < 1)) // the one being used wins
        pad = busy ?? all.find(p => p.index === pad?.index) ?? all[0] ?? null
        if ((pad?.id ?? "") !== padName) { padName = pad?.id ?? ""; say(pad ? "Controller connected" : "Controller disconnected") }
    }
    const btn = i => { const b = pad?.buttons[i]; return b ? Math.max(b.value, +b.pressed) : 0 }
    const axis = i => { const v = pad?.axes[i] ?? 0; return Math.abs(v) < 0.12 ? 0 : Math.sign(v) * (Math.abs(v) - 0.12) / 0.88 }
    const t1 = name => +touch.hold.has(name), unit = v => Math.max(-1, Math.min(1, v))
    const isSwerve = () => ["Swerve", "Mecanum"].includes(L.robot?.brain?.driveType)
    // joint 1: triggers, joint 2: D-pad up/down, joint 3: Y / X, joint 4: D-pad left/right
    const padJoints = [() => btn(6) - btn(7), () => btn(12) - btn(13), () => btn(2) - btn(3), () => btn(14) - btn(15)]
    const joints = [["KeyR", "KeyF"], ["KeyT", "KeyG"], ["KeyY", "KeyH"], ["KeyU", "KeyJ"]]
    const values = {
        arcadeDrive: () => L.ctl.drive, arcadeTurn: () => L.ctl.turn, tankLeft: () => L.ctl.drive + L.ctl.turn, tankRight: () => L.ctl.drive - L.ctl.turn,
        swerveForward: () => L.ctl.drive, swerveTurn: () => -L.ctl.turn, swerveStrafe: () => unit(k("KeyZ") - k("KeyX") - axis(0) - touch.lx), intake: () => +(k("KeyE") || btn(0) > 0.5 || t1("pick")), eject: () => +(k("KeyQ") || btn(1) > 0.5 || t1("drop")),
        ...Object.fromEntries(joints.map(([up, down], i) => [`joint ${i + 1}`, () => unit(k(up) - k(down) + padJoints[i]() + t1(`j${i + 1}+`) - t1(`j${i + 1}-`))])),
    }
    const schemes = new WeakMap(), Input = L.Input
    const bind = o => {
        if (!o.brain || o.brain.brainIndex === undefined) return
        if (!schemes.has(o)) schemes.set(o, { schemeName: "Laker", descriptiveName: "WASD", customized: false, usesGamepad: false, usesTouchControls: false, supportedDrivetrains: ["Arcade", "Tank", "Swerve", "Mecanum"],
            inputs: Object.entries(values).map(([inputName, f]) => ({ inputName, getValue: () => L.robot === o ? f() : 0 })) })
        if (Input.getBrainIndexSchemeMapping(o.brain.brainIndex) !== schemes.get(o)) Input.setBrainIndexSchemeMapping(o.brain.brainIndex, schemes.get(o))
    }
    const steer = () => {
        if (view === 0 && L.robot?.brain?.isFieldOriented) L.robot.brain.resetFieldOrientation() // chase camera: forward means where the robot points; other cameras: field-oriented
        readPad()
        const edge = { start: btn(9), back: btn(8), view: btn(11) }
        if (edge.start && !padPrev.start) toggle(); if (edge.back && !padPrev.back) home(); if (edge.view && !padPrev.view) press.KeyC()
        padPrev = edge
        const slow = k("ShiftLeft", "ShiftRight") || btn(4) ? 0.4 : 1
        // Swerve: left stick moves, right stick turns. Tank: either stick's left/right turns.
        const d = k("KeyW", "ArrowUp") - k("KeyS", "ArrowDown") - axis(1) + touch.ly
        const t = k("KeyD", "ArrowRight") - k("KeyA", "ArrowLeft") + axis(2) + touch.rx + (isSwerve() ? 0 : axis(0) + touch.lx)
        L.ctl.drive = slow * unit(d)
        // Swerve holds its heading when you are not turning, as a real robot's gyro does. It re-aims while still spinning down from a turn.
        const st = isSwerve() && L.robot ? L.state(L.robot) : null, h = st ? L.heading(st) : 0, moving = d || values.swerveStrafe()
        if (!st || t || !moving) { aim = null; settle = t ? performance.now() + 250 : settle } else if (aim === null || performance.now() < settle) aim = h
        const off = aim === null ? 0 : Math.atan2(Math.sin(h - aim), Math.cos(h - aim))
        L.ctl.turn = t ? slow * (st ? 0.45 : 0.6) * unit(t) : Math.max(-0.4, Math.min(0.4, off * 2))
    }
    const drive = o => { L.robot = o; L.ctl.script = steer; own().forEach(bind); sm = null; if (own().length > 1) say(`Now driving ${o.assemblyName}. N: next robot`) }
    // Robots spawned from Synthesis' own menus become the one you drive.
    let seen = new Set(own())
    setInterval(() => { const now = own(); now.forEach(bind); const fresh = now.find(o => !seen.has(o)); seen = new Set(now); if (fresh) drive(fresh); else if (!now.includes(L.robot)) now.length ? drive(now[0]) : (L.robot = null) }, 300)
    const start = window.lakerStart
    const front = o => o.lakerFrontIsX ? Math.PI / 2 : 0 // which way this robot's front points inside its own model
    const home = () => { if (L.robot) { L.robot.setObjectPosition({ pos: start.pos, yaw: start.yaw - front(L.robot) }); sm = null } }
    L.loadRobotFile = async (name, bytes) => {
        say(`Loading ${name}...`, 60)
        try {
            const old = own(), o = await L.addRobotFile(name, bytes, start)
            old.forEach(x => W.sceneRenderer.removeSceneObject(x.id))
            seen = new Set([o]); drive(o); home()
            const d = W.simulationSystem.getSimulationLayer(o.mechanism).drivers, wheels = d.filter(x => x.radius).length
            say(wheels < 2 ? `${name} loaded, but it has no drive wheels, so it can't drive` : `Driving ${o.assemblyName}: ${wheels} wheels (${o.brain.driveType === "Swerve" ? "swerve" : "tank"} drive), ${o.brain.behaviors.filter(x => x.jointIndex).length} arm or lift controls`, 10)
            return o.assemblyName
        } catch (e) { say(`Could not load ${name}: ${e.message ?? e}`, 20); throw e }
    }
    const picker = document.createElement("input"); picker.type = "file"; picker.accept = ".urdf,.zip,.mira"; picker.id = "laker-robot"; picker.style.display = "none"; document.body.append(picker)
    picker.onchange = async () => { const f = picker.files[0]; picker.value = ""; if (f) await L.loadRobotFile(f.name, await f.arrayBuffer()).catch(() => {}) }
    addEventListener("dragover", e => e.preventDefault()); addEventListener("drop", async e => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) await L.loadRobotFile(f.name, await f.arrayBuffer()).catch(() => {}) })
    const cam = sr._mainCamera
    sr._cameraControls.update = dt => {
        if (view === 2) return stock(dt)
        const s = L.robot && L.state(L.robot); if (!s) return stock(dt)
        const h = L.heading(s) + front(L.robot); sm ??= { x: s.p[0], z: s.p[2], h }
        const a = 1 - Math.exp(-dt * 8); sm.x += (s.p[0] - sm.x) * a; sm.z += (s.p[2] - sm.z) * a; sm.h += Math.atan2(Math.sin(h - sm.h), Math.cos(h - sm.h)) * a * 0.6
        if (view === 0) { cam.position.set(sm.x - 2.9 * Math.sin(sm.h), 1.9, sm.z - 2.9 * Math.cos(sm.h)); cam.lookAt(sm.x + Math.sin(sm.h), 0.35, sm.z + Math.cos(sm.h)) }
        else { cam.position.set(0, 11.5, 8); cam.lookAt(0, 0, -1) }
        cam.updateMatrixWorld()
    }
    L.play = { touch, press, toggle, home, running, say, isSwerve, get pad() { return pad }, stats: { fps: 0, speed: 0 }, get note() { return performance.now() < noteUntil ? note : "" } }
    setInterval(() => { if (!L.robot) readPad() }, 500)
    const hud = document.createElement("div"); hud.hidden = !!window.lakerPractice
    hud.style.cssText = "position:fixed;right:112px;bottom:12px;z-index:9999;background:#000b;color:#fff;font:13px/1.45 system-ui;padding:8px 12px;border-radius:8px;pointer-events:none;white-space:pre"
    document.body.append(hud)
    let n = 0, sim = 0, t = performance.now(), draws = 0
    const u = W.physicsSystem.update; W.physicsSystem.update = dt => { u(dt); n++; sim += 1 / 60 }
    const r = sr._composer.render; sr._composer.render = dt => { draws++; r(dt) }
    setInterval(() => { const s = (performance.now() - t) / 1000, pct = Math.round(sim / s * 100)
        const held = W.physicsSystem.isPaused ? "PAUSED: press Finish in the Synthesis setup panel to continue\n" : ""
        hud.textContent = held + (performance.now() < noteUntil ? note + "\n" : "") + `${running() ? "Space: stop match" : "Space: START MATCH"}   C: camera   Shift: slow\nW/S drive   A/D turn   ${L.robot?.brain?.driveType === "Swerve" ? "Z/X strafe   " : ""}E pick up   Q release   Backspace: back to start\nArm: R/F   extend: T/G   claw: Y/H   L: LOAD A ROBOT FILE (or drag one here)\n${pad ? "Controller: left stick move, right stick turn, A pick up, B release, triggers arm, D-pad extend, X/Y claw, Start match, Back reset\n" : ""}${Math.round(draws / s)} frames/s   simulation speed ${pct}%${pct < 90 ? "  (computer too slow for real time)" : ""}   ${L.robots().length} robots`
        L.play.stats = { fps: Math.round(draws / s), speed: pct }
        n = sim = draws = 0; t = performance.now() }, 1000)
    if (L.robot) drive(L.robot)
}

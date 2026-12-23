// Runs INSIDE each Synthesis browser window. Uses Synthesis' own modules (served by its Vite dev server);
// it does not contain any physics. Robots move only through InputSystem -> SkidSteerDriveBehavior -> WheelDriver -> Jolt.
window.lab = await (async () => {
    const load = p => window.lakerModules?.[p] ?? import(p) // optimized builds expose the modules through src/laker/lab.ts
    const [World, MPS, Wrapper, Loader, MSO, Input, Physics, Match, JoltMod, Proto, Urdf] = await Promise.all([
        load("/src/systems/World.ts"),
        load("/src/systems/multiplayer/MultiplayerSystem.ts"),
        load("/src/systems/multiplayer/MultiplayerWorkerWrapper.ts"),
        load("/src/mirabuf/MirabufLoader.ts"),
        load("/src/mirabuf/MirabufSceneObject.ts"),
        load("/src/systems/input/InputSystem.ts"),
        load("/src/systems/physics/PhysicsSystem.ts"),
        load("/src/systems/match_mode/MatchMode.ts"),
        load("/src/util/loading/JoltSyncLoader.ts"),
        load("/src/proto/mirabuf.js"),
        load("/src/urdf/URDFLoader.ts"),
    ])
    const W = World.default, Cache = Loader.default, MiraType = Loader.MiraType
    const mirabuf = Proto.mirabuf ?? Proto.default?.mirabuf, JOLT = JoltMod.default
    const ctl = { drive: 0, turn: 0, script: null, since: 0 }
    const L = { ctl, W, Input: Input.default, robot: null, rec: null, errors: [], counts: { sent: {}, got: {} } }
    window.addEventListener("error", e => L.errors.push(String(e.message)))
    window.addEventListener("unhandledrejection", e => L.errors.push(String(e.reason?.stack ?? e.reason)))

    const r4 = x => Math.round(x * 1e4) / 1e4
    const vec = v => [r4(v.GetX()), r4(v.GetY()), r4(v.GetZ())]
    const root = o => W.physicsSystem.getBody(o.getRootNodeId())
    function state(o) {
        const b = root(o)
        if (!b) return null
        const q = b.GetRotation(), rot = [r4(q.GetX()), r4(q.GetY()), r4(q.GetZ()), r4(q.GetW())]
        return { p: vec(b.GetCenterOfMassPosition()), q: rot, v: vec(b.GetLinearVelocity()), w: vec(b.GetAngularVelocity()) }
    }
    L.state = state
    L.robots = () => W.sceneRenderer.mirabufSceneObjects.getRobots()
    L.field = () => W.sceneRenderer.mirabufSceneObjects.getField()
    L.pieces = () => {
        const f = L.field()
        return f ? [...f.mirabufInstance.parser.rigidNodes.values()].filter(n => n.isGamePiece && f.mechanism.nodeToBody.has(n.id)) : []
    }
    L.pieceStates = () => {
        const f = L.field(), out = {}
        for (const n of L.pieces()) {
            const b = W.physicsSystem.getBody(f.mechanism.getBodyByNodeId(n.id))
            if (b) out[n.id] = vec(b.GetCenterOfMassPosition())
        }
        return out
    }

    L.join = async ({ url, room, name, isHost, wire = name, onServer }) => {
        const ws = new Wrapper.MultiplayerWorker(url)
        // our own relay adds team, place and host to its messages; look at them just before Synthesis does
        if (onServer) { let h; Object.defineProperty(ws, "onServerMessage", { set: f => { h = f }, get: () => m => { onServer(m); return h?.(m) } }) }
        W.reset("none")
        const ok = await MPS.default.setup(ws.init(room, wire), name, isHost)
        // counters + reconciliation measurement; the original handlers are still what runs
        const sys = W.multiplayerSystem, send = ws.sendPeer.bind(ws), recv = ws.onPeerMessage
        ws.sendPeer = m => { L.counts.sent[m.type] = (L.counts.sent[m.type] ?? 0) + 1; send(m) }
        ws.onPeerMessage = m => {
            L.counts.got[m.type] = (L.counts.got[m.type] ?? 0) + 1
            if (!L.rec || m.type !== "update") return recv(m)
            const now = Date.now(), obj = W.sceneRenderer.sceneObjects.get(m.data.sceneObject.sceneObjectKey)
            const a = obj && state(obj), mine = L.robot && state(L.robot)
            const hitsMine = L.robot && m.data.touchedBodies.some(t => t.sceneObjectId === L.robot.id)
            const res = recv(m)
            const b = obj && state(obj), mine2 = hitsMine && state(L.robot)
            const d = (x, y) => Math.hypot(x.p[0] - y.p[0], x.p[1] - y.p[1], x.p[2] - y.p[2])
            if (a && b) L.rec.snaps.push([now - L.rec.t0, m.data.sceneObject.sceneObjectKey, r4(d(a, b)), now - m.timestamp])
            if (hitsMine && mine2) L.rec.overrides.push([now - L.rec.t0, r4(d(mine, mine2)), r4(Math.hypot(mine.v[0] - mine2.v[0], mine.v[2] - mine2.v[2]))])
            return res
        }
        return { ok, room: sys?.roomId, id: sys?.clientId }
    }

    async function cached(file, type) {
        const info = await Cache.cacheRemote(file, type, {})
        return { info, assembly: await Cache.get(info.hash) }
    }
    // Same steps as Synthesis' own spawnCachedMira()/broadcastSpawn(), minus the configuration pop-up panel.
    async function spawn(file, type, before, place) { const { info, assembly } = await cached(file, type); return add(info, assembly, type, before, place) }
    async function add(info, assembly, type, before, place) {
        const o = await MSO.createMirabuf(info.hash, assembly)
        before?.(o)
        W.sceneRenderer.registerSceneObject(o)
        if (place) o.setObjectPosition(place) // before telling anyone, so it never appears on top of something else
        const mp = W.multiplayerSystem
        if (mp) {
            mp.broadcast({
                type: "newObject", timestamp: Date.now(),
                data: {
                    sceneObjectId: o.id, assemblyHash: info.hash, miraType: info.miraType, initialPreferences: o.getPreferenceData(), initialPhysicsData: o.getUpdateData().bodies,
                    assembly: type === MiraType.FIELD ? undefined : mirabuf.Assembly.encode(assembly).finish(),
                },
            })
            mp.registerOwnSceneObject(o.id)
        }
        return o
    }
    // A robot file from a student: .urdf (plain text), .zip (URDF with CAD meshes) or .mira (Synthesis' own format). Replaces nothing by itself.
    L.addRobotFile = async (name, bytes, { alliance, station, pos, yaw }) => {
        const buffer = bytes instanceof ArrayBuffer ? bytes : new Uint8Array(bytes).buffer, quiet = { update() {}, done() {}, fail() {} }
        let info, assembly
        if (/\.mira$/i.test(name)) { const r = await Cache.cacheLocalAndReturn(buffer, MiraType.ROBOT); if (!r) throw new Error("This file is not a robot"); info = r.cacheInfo; assembly = r.assembly }
        else {
            assembly = (await Urdf.loadURDF(buffer, name, quiet)).assembly
            assembly.info.name = name.replace(/\.[^.]+$/, "")
            info = await Cache.storeAssemblyInCache(assembly, { miraType: MiraType.ROBOT })
            if (!info) throw new Error("Synthesis could not store this robot")
        }
        const frontIsX = assembly.data.parts.userData?.data?.urdfImport === "true" // URDF robots face +X, Fusion exports usually +Z
        const o = await add(info, assembly, MiraType.ROBOT, x => {
            x.alliance = alliance; x.station = station
            const m = JSON.parse(assembly.data.parts.userData?.data?.["laker:manipulator"] ?? "null"), p = x.robotPreferences
            const node = link => x.mirabufInstance.parser.partToNodeMap.get(link)?.id
            if (m) {
                Object.assign(p.intake, { parentNode: node(m.intake.link), deltaTransformation: m.intake.delta, zoneDiameter: m.intake.diameter, maxPieces: m.intake.pieces, animationDuration: 0.25 })
                Object.assign(p.ejector, { parentNode: node(m.ejector.link), deltaTransformation: m.ejector.delta, ejectorVelocity: m.ejector.velocity })
                x.savePreferences()
            }
        }, pos && { pos, yaw: yaw - (frontIsX ? Math.PI / 2 : 0) })
        if (assembly.data.parts.userData?.data?.["laker:swerve"]) o.brain.configureDriveBehavior("Swerve")
        o.lakerFrontIsX = frontIsX
        return o
    }
    L.spawnField = async file => { await spawn(file, MiraType.FIELD); W.physicsSystem.deactivateGamepieces(); return L.pieces().length }
    L.spawnRobot = async (file, { alliance, station, pos, yaw }) => {
        const o = (L.robot = await spawn(file, MiraType.ROBOT, x => { x.alliance = alliance; x.station = station }, { pos, yaw }))
        Input.default.setBrainIndexSchemeMapping(o.brain.brainIndex, {
            schemeName: "lab", descriptiveName: "lab", customized: false, usesGamepad: false, usesTouchControls: false,
            inputs: [
                { inputName: "arcadeDrive", getValue: () => ctl.drive },
                { inputName: "arcadeTurn", getValue: () => ctl.turn },
            ],
        })
        L.place(pos, yaw)
        return o.id
    }
    L.place = (pos, yaw) => { ctl.script = null; ctl.drive = ctl.turn = 0; L.robot.setObjectPosition({ pos, yaw }) }
    L.movePiece = (id, [x, y, z]) => {
        const f = L.field(), bodyId = f.mechanism.getBodyByNodeId(id), b = W.physicsSystem.getBody(bodyId)
        const c = b.GetCenterOfMassPosition(), p = b.GetPosition(), q = b.GetRotation()
        const np = new JOLT.RVec3(p.GetX() + x - c.GetX(), p.GetY() + y - c.GetY(), p.GetZ() + z - c.GetZ())
        W.physicsSystem.setBodyPositionAndRotation(bodyId, np, new JOLT.Quat(q.GetX(), q.GetY(), q.GetZ(), q.GetW()))
        // identical message to the one Synthesis' drag tool sends
        W.multiplayerSystem?.broadcast({ type: "updatePhysicsBody", data: W.physicsSystem.getRNUpdateData(f.id, id) })
    }

    // ---- scripted drivers: they only produce joystick values ----
    const clamp = (x, m = 1) => Math.max(-m, Math.min(m, x))
    const heading = s => Math.atan2(2 * (s.q[3] * s.q[1] + s.q[0] * s.q[2]), 1 - 2 * (s.q[1] ** 2 + s.q[0] ** 2))
    L.heading = heading
    function toward(s, [gx, gz], speed = 0.7) {
        const e0 = heading(s) - Math.atan2(gx - s.p[0], gz - s.p[2]), e = Math.atan2(Math.sin(e0), Math.cos(e0))
        ctl.turn = clamp(e * 0.7, 0.5)
        ctl.drive = speed * Math.max(0, Math.cos(e))
    }
    const scripts = {
        steps: ({ list }) => t => { const k = list.findLast(x => t >= x[0]) ?? [0, 0, 0]; ctl.drive = k[1]; ctl.turn = k[2] },
        patrol: ({ path, speed }) => {
            let i = 0, stuck = 0, back = 0, last = 0
            return (t, s) => {
                const dt = t - last; last = t
                if (Math.hypot(path[i][0] - s.p[0], path[i][1] - s.p[2]) < 0.6) i = (i + 1) % path.length
                stuck = Math.hypot(s.v[0], s.v[2]) < 0.15 ? stuck + dt : 0
                if (stuck > 1.5) { back = 0.9; stuck = 0; i = (i + 1) % path.length }
                if (back > 0) { back -= dt; ctl.drive = -0.6; ctl.turn = 0.3 } else toward(s, path[i], speed)
            }
        },
        chasePiece: ({ id, speed }) => (t, s) => { const p = L.pieceStates()[id]; if (p) toward(s, [p[0], p[2]], speed) },
    }
    // Human-play opponents: wander, ram whoever is handy, or shove a piece toward their own grid. Idle outside a match.
    scripts.brawler = ({ grid }) => {
        let goal = null, until = 0, stuck = 0, back = 0, last = 0
        return (t, s) => {
            const dt = t - last; last = t
            if (!L.match.get().isMatchEnabled()) { ctl.drive = ctl.turn = 0; return }
            if (t > until) {
                until = t + 3 + Math.random() * 4
                const r = Math.random(), others = L.robots().filter(o => o !== L.robot), ps = Object.keys(L.pieceStates()), pick = a => a[Math.random() * a.length | 0]
                goal = r < 0.35 && others.length ? { bot: pick(others) } : r < 0.75 && ps.length ? { piece: pick(ps) } : { at: [Math.random() * 6 - 3, -1.36 + Math.random() * 5 - 2.5] }
            }
            let g = goal.at
            if (goal.bot) { const o = state(goal.bot); g = o ? [o.p[0], o.p[2]] : [0, -1.4] }
            if (goal.piece) { const p = L.pieceStates()[goal.piece]; if (!p) return; const behind = Math.sign(grid) * (p[0] - s.p[0]) > 0.3; g = behind ? (Math.hypot(p[0] - s.p[0], p[2] - s.p[2]) < 0.75 ? [grid, p[2]] : [p[0], p[2]]) : [p[0] - Math.sign(grid) * 1.3, p[2] + (p[2] > -1.4 ? -0.8 : 0.8)] }
            stuck = Math.hypot(s.v[0], s.v[2]) < 0.12 ? stuck + dt : 0
            if (stuck > 1.6) { back = 0.9; stuck = 0; until = 0 }
            if (back > 0) { back -= dt; ctl.drive = -0.6; ctl.turn = 0.3 } else toward(s, g, 0.7)
        }
    }
    L.run = (name, opts, startAt) => { const f = scripts[name](opts ?? {}); ctl.script = s => { const t = (Date.now() - startAt) / 1000; t >= 0 && f(t, s) } }
    L.stop = () => { ctl.script = null; ctl.drive = ctl.turn = 0 }

    // ---- per-physics-step recorder ----
    const ps = W.physicsSystem, step = ps.update.bind(ps)
    ps.update = dt => {
        if (L.robot && ctl.script) { const s = state(L.robot); s && ctl.script(s) }
        const c0 = performance.now()
        step(dt)
        const R = L.rec
        if (!R) return
        const now = Date.now()
        R.cost += performance.now() - c0; R.simTime += Physics.getLastDeltaT(); R.steps++
        const f = { t: now - R.t0, c: [r4(ctl.drive), r4(ctl.turn)], r: {} }
        for (const o of L.robots()) f.r[o.id] = state(o)
        if (now - R.lastPiece > 90) { R.lastPiece = now; f.g = L.pieceStates(); f.s = [W.scoreTracker.redScore, W.scoreTracker.blueScore] }
        R.frames.push(f)
    }
    const sr = W.sceneRenderer, draw = sr._composer.render.bind(sr._composer)
    sr._composer.render = dt => { if (L.rec) L.rec.draws++; draw(dt) }
    L.recordStart = t0 => { L.rec = { t0, frames: [], snaps: [], overrides: [], draws: 0, steps: 0, simTime: 0, cost: 0, lastPiece: 0, counts0: structuredClone(L.counts), begin: Date.now() } }
    L.recordStop = () => {
        const R = L.rec; L.rec = null
        const diff = (a, b) => Object.fromEntries(Object.entries(a).map(([k, v]) => [k, v - (b[k] ?? 0)]).filter(x => x[1]))
        return {
            own: L.robot?.id, wall: (Date.now() - R.begin) / 1000, steps: R.steps, draws: R.draws, simTime: R.simTime, stepMs: R.cost / R.steps,
            frames: R.frames, snaps: R.snaps, overrides: R.overrides, sent: diff(L.counts.sent, R.counts0.sent), got: diff(L.counts.got, R.counts0.got),
            rtt: (W.multiplayerSystem?.latencyMS ?? -0.5) * 2, heapMB: Math.round((performance.memory?.usedJSHeapSize ?? 0) / 1e6), errors: L.errors.splice(0),
        }
    }
    L.match = { start: cfg => { const m = Match.default.getInstance(); if (cfg) m.setMatchModeConfig({ ...m.matchModeConfig, ...cfg }); return m.start(null, true, false) }, get: () => Match.default.getInstance() }
    L.info = () => {
        const gl = document.createElement("canvas").getContext("webgl2"), x = gl?.getExtension("WEBGL_debug_renderer_info")
        const f = L.field()
        return { gpu: x && gl.getParameter(x.UNMASKED_RENDERER_WEBGL), robots: L.robots().length, field: !!f, pieces: L.pieces().length, zones: f?.fieldPreferences?.scoringZones?.map(z => [z.name, z.alliance, z.points]), spawn: f?.fieldPreferences?.spawnLocations, errors: L.errors }
    }
    return L
})()

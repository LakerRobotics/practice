// The practice page: start screen, buttons, touch controls. Loads after Synthesis (see boot.js).
const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild }
const ROBOTS = [["5053 Manual Pickup", "robots/5053-ManualPickup.urdf"], ["Laker Reach", "robots/laker-reach.urdf"], ["Dozer (simple)", "Downloadables/mira/robots/Dozer v12.mira"]]
const HELP = `<table><tr><th></th><th>Controller</th><th>Keyboard</th></tr>
<tr><td>Drive</td><td>Left stick</td><td>W A S D, Z / X sideways</td></tr><tr><td>Turn</td><td>Right stick</td><td>A / D</td></tr>
<tr><td>Pick up / release</td><td>Hold A / press B</td><td>Hold E / press Q</td></tr><tr><td>Arm back / forward</td><td>Left / right trigger</td><td>R / F</td></tr>
<tr><td>Extend / retract</td><td>D-pad up / down</td><td>T / G</td></tr><tr><td>Claw close / open</td><td>X / Y</td><td>Y / H</td></tr>
<tr><td>Start match, back to start</td><td>Start, Back</td><td>Space, Backspace</td></tr><tr><td>Slow, camera</td><td>Left bumper, press right stick</td><td>Shift, C</td></tr></table>`
const RELAY = document.querySelector('meta[name="laker-relay"]')?.content
document.body.classList.add("lk-page")
const start = el(`<div id="lk-start" class="lk"><div><h1><b>5053</b> Laker practice field</h1><p>Pick a robot and drive it on the 2023 CHARGED UP field. The game runs on your own device.</p>
<div class="robots">${ROBOTS.map((r, i) => `<button data-i="${i}" aria-pressed="${!i}">${r[0]}</button>`).join("")}<button data-file aria-pressed="false">Load my own robot...</button></div>
<button class="go" disabled>Loading the field...</button> <span id="lk-pad"></span><div id="lk-msg" role="status"></div>
<div id="lk-together"${RELAY ? "" : " hidden"}><h2>Play together (up to 3 against 3)</h2><div class="row"><input class="nick" maxlength="14" placeholder="Nickname" aria-label="Nickname" autocomplete="off"><button class="team blue" data-t="blue" aria-pressed="true">Blue</button><button class="team red" data-t="red" aria-pressed="false">Red</button></div>
<div class="row" style="margin-top:10px"><button class="create" disabled>Create a room</button> or <input class="code" maxlength="5" placeholder="CODE" aria-label="Room code" autocomplete="off" autocapitalize="characters"><button class="join" disabled>Join room</button></div><small>Use a nickname, not your real name. Everyone in the room can see it.</small></div>${HELP}
<small>Plug in or pair a controller, then press any button on it. Unofficial, made by FRC Team 5053. Based on the open-source Synthesis project by Autodesk (Apache 2.0), modified; not endorsed by Autodesk or FIRST. <a href="LICENSES.txt" target="_blank">Licenses</a></small></div></div>`)
document.body.append(start)
const go = start.querySelector(".go"), padNote = start.querySelector("#lk-pad"), buttons = [...start.querySelectorAll(".robots button")]
const msg = start.querySelector("#lk-msg"), nick = start.querySelector(".nick"), codeIn = start.querySelector(".code"), create = start.querySelector(".create"), joinB = start.querySelector(".join")
let ticker = 0, roomBar = false, room = null, seat = null, team = "blue"
try { nick.value = localStorage.getItem("lk-nick") ?? "" } catch {}
codeIn.value = location.hash.match(/room=([A-Za-z0-9]{5})/)?.[1] ?? ""; msg.textContent = sessionStorage.getItem("lk-msg") ?? (codeIn.value && RELAY ? `You are invited to room ${codeIn.value}. Enter a nickname and press Join room.` : ""); sessionStorage.removeItem("lk-msg")
let choice = { path: ROBOTS[0][1] }, started = false
const pick = b => buttons.forEach(x => x.setAttribute("aria-pressed", x === b))
buttons.forEach(b => b.onclick = () => {
    if (b.dataset.i) { choice = { path: ROBOTS[b.dataset.i][1] }; pick(b); return }
    const f = document.createElement("input"); f.type = "file"; f.style.display = "none"; document.body.append(f); f.onchange = async () => { f.remove(); if (!f.files[0]) return; choice = { name: f.files[0].name, bytes: await f.files[0].arrayBuffer() }; b.textContent = f.files[0].name; pick(b) }; f.click()
})
const fail = e => { console.error(e); go.disabled = true; go.textContent = "This device could not start the game"; start.querySelector("p").textContent = String(e?.message ?? e) }
setInterval(() => { if (!started) padNote.textContent = [...navigator.getGamepads()].some(Boolean) ? "Controller connected" : "" }, 500)
const until = (f, ms, what) => new Promise((ok, bad) => { const t0 = performance.now(), i = setInterval(() => { if (f()) { clearInterval(i); ok() } else if (performance.now() - t0 > ms) { clearInterval(i); bad(new Error(what)) } }, 100) })
const file = async p => { const r = await fetch(encodeURI(p)); if (!r.ok) throw new Error("Could not download " + p); return r.arrayBuffer() }

try {
    await until(() => window.World?.isAlive && window.lakerModules, 60000, "The 3D engine did not start. Try the newest version of Chrome, Edge or Safari.")
    window.lakerStart = { alliance: "blue", station: 1, pos: [3, .12, -1.36], yaw: -Math.PI / 2 }
    await import("./client.js"); await until(() => window.lab, 30000, "The game did not load.")
    if (navigator.maxTouchPoints > 0) World.sceneRenderer._renderer?.setPixelRatio?.(Math.min(devicePixelRatio, 1.25))
    await lab.spawnField("Downloadables/mira/fields/FRC Field 2023 v10.mira")
    // Synthesis' own toolbar is hidden here: this page has its own buttons, and its menus can pause the game.
    const bar = [...document.querySelectorAll("#root *")].find(x => { const c = getComputedStyle(x); return c.position === "fixed" && c.zIndex === "1200" && c.top === "0px" })
    if (bar) { bar.style.display = "none"; document.documentElement.style.setProperty("--top-bar-height", "0px"); World.sceneRenderer.sceneTopOffset = 0 }
    await import("./play-client.js"); await until(() => lab.loadRobotFile, 5000, "The controls did not load.")
    ready(true)
} catch (e) { fail(e) }

function ready(on) { go.disabled = create.disabled = joinB.disabled = !on; go.textContent = on ? (room ? "Drive this robot" : RELAY ? "Practice alone" : "Drive") : "Loading..." }
// ---- playing together ----
const PLACES = (alliance, station) => ({ alliance, station, pos: [alliance === "red" ? -3 : 3, .12, [0, -2.2, 2.2][station - 1] - 1.36], yaw: (alliance === "red" ? 1 : -1) * Math.PI / 2 })
function onServer(m) {
    if (m.type === "sendinfo") seat = m
    if (m.type !== "kick" || !m.host_id) return
    // The field belongs to the host. When the host leaves, the next player takes it over, so the game goes on.
    const sys = World.multiplayerSystem, f = lab.field(), left = sys.clientToObjectMap.get(m.client_id), i = f && left ? left.indexOf(f.id) : -1
    if (i >= 0) { left.splice(i, 1); const mine = m.host_id === sys.clientId, list = sys.clientToObjectMap.get(m.host_id) ?? []; list.push(f.id); sys.clientToObjectMap.set(m.host_id, list); f._multiplayerOwningClientId = mine ? undefined : m.host_id }
    if (m.host_id === sys.clientId && !sys.isHost) { sys.isHost = true; lab.play.say("The host left. Your device now keeps the score.") }
}
const giveUp = why => { sessionStorage.setItem("lk-msg", why); location.reload() } // a clean start is the simplest way back
async function together(code, again = false) {
    ready(false); msg.textContent = code ? "Joining..." : "Creating a room..."
    const name = (nick.value.trim() || "Player").replace(/[^\p{L}\p{N} _.-]/gu, "").slice(0, 14); try { localStorage.setItem("lk-nick", nick.value.trim()) } catch {}
    try {
        let r
        for (let i = 0; i < (again ? 1 : 3) && !(r?.ok && seat); i++) { // a slow device or network can miss the first try
            if (i) { World.multiplayerSystem?.destroy(); await new Promise(x => setTimeout(x, 700)) }
            seat = null; r = await lab.join({ url: RELAY, room: code || null, name, wire: team + "|" + name, isHost: !code, onServer })
        }
        if ((!r.ok || !seat) && again) { World.multiplayerSystem?.destroy(); return false }
        if (!r.ok || !seat) return giveUp(code ? `Could not join room ${code}. Check the code; the room may be full or closed.` : "The game server did not answer. You can still practice alone.")
        room = seat.room_id; Object.assign(window.lakerStart, PLACES(seat.alliance, seat.station)); history.replaceState(null, "", location.search + "#room=" + room)
        // first one in (a new room, or first back after everyone was cut off) brings the field
        const first = seat.host_id === seat.client_id; World.multiplayerSystem.isHost = first
        if (first) await lab.spawnField("Downloadables/mira/fields/FRC Field 2023 v10.mira"); else await until(() => lab.field(), 45000, "The field did not arrive from the other player.")
        await driveChoice(); lab.play.say(seat.alliance === team ? `Room ${room}: you are ${seat.alliance} ${seat.station}` : `${team} was full, so you are ${seat.alliance} ${seat.station}`, 10)
        return true
    } catch (e) { console.error(e); giveUp("Could not start the room: " + (e.message ?? e)) }
}
let rejoining = false
async function rejoin() { // the connection dropped: try for about a minute and a half
    if (rejoining) return; rejoining = true
    for (let i = 0; i < 20; i++) { await new Promise(r => setTimeout(r, i ? 4000 : 800 + Math.random() * 1200)); if (await together(room, true)) { rejoining = false; return } }
    giveUp(`The connection to room ${room} was lost. You can join again if the room is still open.`)
}
create.onclick = () => together(""); joinB.onclick = () => { const c = codeIn.value.trim().toUpperCase(); c.length === 5 ? together(c) : (msg.textContent = "Room codes have 5 letters or numbers.") }
start.querySelectorAll(".team").forEach(b => b.onclick = () => { team = b.dataset.t; start.querySelectorAll(".team").forEach(x => x.setAttribute("aria-pressed", x === b)) })

go.onclick = driveChoice
async function driveChoice() {
    ready(false); go.textContent = "Loading robot..."
    try { await lab.loadRobotFile(choice.name ?? choice.path.split("/").pop(), choice.bytes ?? await file(choice.path)) }
    catch (e) { ready(true); msg.textContent = "That robot could not be loaded: " + (e.message ?? e); return }
    ready(true); msg.textContent = ""; if (room) start.querySelector("#lk-together").hidden = true; start.hidden = true; start.style.display = "none"; document.activeElement?.blur(); if (!started || (room && !roomBar)) { document.querySelectorAll("#lk-bar,#lk-info,#lk-touch").forEach(x => x.remove()); clearInterval(ticker); started = true; roomBar = !!room; controls() }
}

// A game piece that ends up off the field goes back to where it started (the host does this, for everyone).
let homes = {}
setInterval(() => {
    if (!window.lab?.field?.() || (room && !World.multiplayerSystem?.isHost)) return
    for (const [id, p] of Object.entries(lab.pieceStates())) { if (Math.abs(p[0]) > 9.5 || Math.abs(p[2]) > 6 || p[1] < -0.5) { if (homes[id]) lab.movePiece(id, homes[id]) } else homes[id] ??= p }
}, 1000)

function controls() {
    const P = lab.play, bar = el(`<div id="lk-bar" class="lk"><button data-a="match"></button><button data-a="home">Reset</button><button data-a="cam">Camera</button><button data-a="robots">Robots and help</button><button data-a="touch">Touch controls</button>${room ? `<button data-a="invite">Copy invite link</button><button data-a="leave">Leave room</button>` : ""}</div>`), info = el(`<div id="lk-info" class="lk"></div>`)
    const act = { match: () => P.toggle(), home: () => P.home(), cam: () => P.press.KeyC(), robots: () => { start.hidden = false; start.style.display = "" }, invite: () => navigator.clipboard?.writeText(location.origin + location.pathname + "#room=" + room).then(() => P.say("Invite link copied"), () => P.say("Room code: " + room)), leave: () => { history.replaceState(null, "", location.pathname); location.reload() }, touch: () => { pads.hidden = !pads.hidden; pads.style.display = pads.hidden ? "none" : "" } }
    bar.onclick = e => { act[e.target.dataset.a]?.(); e.target.blur?.() }
    const pads = el(`<div id="lk-touch" class="lk"><div class="stick" data-s="l" style="left:18px"><i></i></div><div class="stick" data-s="r" style="right:18px"><i></i></div>
<div class="pads" style="left:166px;bottom:20px"><button data-h="j1-">Arm fwd</button><button data-h="j2+">Extend</button><button data-h="j1+">Arm back</button><button data-h="j2-">Retract</button></div>
<div class="pads" style="right:166px;bottom:20px"><button data-h="j3+">Claw close</button><button data-h="pick">PICK UP</button><button data-h="j3-">Claw open</button><button data-h="drop">RELEASE</button></div></div>`)
    pads.hidden = !(matchMedia("(pointer: coarse)").matches); pads.style.display = pads.hidden ? "none" : ""
    for (const s of pads.querySelectorAll(".stick")) {
        const knob = s.firstElementChild, set = (x, y) => { knob.style.transform = `translate(${x * 40}px,${y * 40}px)`; if (s.dataset.s === "l") { P.touch.lx = x; P.touch.ly = -y } else P.touch.rx = x }
        const move = e => { const b = s.getBoundingClientRect(); let x = (e.clientX - b.left - 65) / 50, y = (e.clientY - b.top - 65) / 50; const m = Math.max(1, Math.hypot(x, y)); x /= m; y /= m; set(Math.abs(x) < .12 ? 0 : x, Math.abs(y) < .12 ? 0 : y) }
        s.onpointerdown = e => { s.setPointerCapture(e.pointerId); move(e) }; s.onpointermove = e => s.hasPointerCapture(e.pointerId) && move(e); s.onpointerup = s.onpointercancel = () => set(0, 0)
    }
    for (const b of pads.querySelectorAll("[data-h]")) {
        const off = () => { P.touch.hold.delete(b.dataset.h); b.classList.remove("on") }
        b.onpointerdown = e => { b.setPointerCapture(e.pointerId); P.touch.hold.add(b.dataset.h); b.classList.add("on") }; b.onpointerup = b.onpointercancel = b.onlostpointercapture = off
    }
    pads.oncontextmenu = e => e.preventDefault(); document.body.append(bar, info, pads)
    const tick = () => { bar.firstElementChild.textContent = P.running() ? "Stop match" : "Start match"; const s = P.stats; const lost = room && (rejoining || !World.multiplayerSystem); if (lost) rejoin(); info.textContent = `${room ? (lost ? "CONNECTION LOST. Reconnecting...\n" : `Room ${room}   ${World.multiplayerSystem.clientToInfoMap.size + 1} player(s)\n`) : ""}${s.fps} frames/s, speed ${s.speed}%${P.pad ? "\nController connected" : ""}${P.note ? "\n" + P.note : ""}` }
    tick(); ticker = setInterval(tick, 500)
}

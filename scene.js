import { loadProgram, Player, paintPose } from "./motion-player.js";
const canvas = document.querySelector("#garden");
const ctx = canvas.getContext("2d");
let data;
let player, identity = "", requested = "", timer, active = false, scenePage = "";
let queued, busyBirth, held, paused = false;
const motion = matchMedia("(prefers-reduced-motion: reduce)");
const clock = () => performance.now();

function rect(x, y, w, h, color) {
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w, h);
}

function cloud(x, y) {
    rect(x, y + 7, 33, 6, "#d8f3df");
    rect(x + 5, y + 3, 24, 8, "#fbf8e3");
    rect(x + 11, y, 11, 6, "#fbf8e3");
}

function blooms(x, y, color) {
    rect(x + 3, y - 1, 2, 8, "#456a4c");
    rect(x, y, 8, 2, color);
    rect(x + 3, y - 3, 2, 8, color);
    rect(x + 3, y, 2, 2, "#fff0ae");
}

function leaves(x, y) {
    rect(x, y + 10, 5, 20, "#79604b");
    rect(x - 12, y + 2, 29, 20, "#3c7059");
    rect(x - 8, y - 3, 22, 17, "#528a62");
    rect(x - 3, y - 8, 12, 11, "#73a46a");
    rect(x - 9, y + 4, 5, 4, "#a0bb70");
}

function draw(step) {
    const frame = paused || motion.matches ? 0 : Math.floor(clock() / 700) % 2;
    const panelTop = document.querySelector("#content .panel")?.offsetTop ?? 172;
    const top = Math.max(46, Math.min(92, panelTop - 72));
    const dx = step?.x ?? 0;
    rect(0, 0, 172, 320, "#abcfc3");
    rect(0, 38, 172, 50, "#c6e6cf");
    rect(123, 43, 21, 21, "#ffe6a3");
    rect(126, 40, 15, 27, "#ffe6a3");
    cloud(12, 48);
    cloud(77, 64);
    rect(0, 83, 172, 15, "#93b587");
    rect(0, 76, 52, 21, "#9bbd91");
    rect(109, 73, 63, 25, "#93b587");
    rect(129, 68, 30, 15, "#93b587");
    rect(0, 96, 172, 112, "#a1ba73");
    rect(0, 113, 172, 82, "#c4d38a");
    rect(0, 135, 34, 40, "#b0c67d");
    rect(131, 126, 41, 51, "#b0c67d");
    leaves(15, 90);
    leaves(154, 96);
    rect(25, 160, 124, 16, "#d5cb91");
    rect(34, 154, 103, 27, "#ddd29b");
    rect(50, 150, 70, 33, "#e3d9a6");
    const shadow = top + 60;
    rect(61 + dx, shadow, 50, 8, "#899961");
    rect(69 + dx, shadow - 2, 32, 12, "#899961");
    [[9, 145], [22, 169], [41, 135], [124, 143], [145, 180], [154, 148], [8, 183]].forEach(([x, y], i) =>
        blooms(x, y, i % 2 ? "#f8d28a" : "#e58f96"));
    for (const [x, y] of [[49, 183], [132, 183], [38, 158], [127, 169], [17, 127]]) {
        rect(x, y, 4, 2, "#849f64");
        rect(x + 1, y - 2, 2, 2, "#849f64");
    }
    const sprite = data?.sprite?.[frame];
    if (step && player && data?.phase >= 3) {
        paintPose(ctx, player.program, step, 54, top, 4);
        canvas.dataset.clip = player.program.clips[step.key[0]].id;
        canvas.dataset.frame = step.key[1];
        canvas.dataset.x = step.x;
    } else if (sprite) {
        for (let i = 0; i < sprite.pixels.length; ++i) {
            const ink = Number(sprite.pixels[i]);
            if (ink) rect(54 + (i % 16) * 4, top + Math.floor(i / 16) * 4, 4, 4, sprite.palette[ink]);
        }
    } else if (data?.phase === 1 || data?.phase === 2) {
        const y = 137 - frame * 2;
        rect(76, y + 4, 20, 11, "#714c3c");
        rect(80, y, 12, 19, "#714c3c");
        rect(80, y + 4, 12, 11, "#c49563");
        rect(88, y + 4, 4, 4, "#f8d591");
        rect(84, y - 8, 4, 9, "#427957");
        rect(76, y - 9, 8, 4, "#589760");
        rect(88, y - 12, 8, 5, "#589760");
        if (data.phase === 2) blooms(105, y - 8, "#fff3a5");
    }
}


function refresh() {
    clearTimeout(timer);
    if (!active || document.hidden) return;
    const now = clock();
    canvas.dataset.motion = paused ? "paused" : motion.matches ? "reduced" : "playing";
    let step;
    if (player && data.phase >= 3) {
        if (paused || motion.matches) {
            held ??= player.sample(player.start);
            step = held;
        } else step = player.sample(now);
        if (busyBirth && !player.action) { finishBirth(); return; }
    }
    draw(step);
    if (!paused && !motion.matches && (step || data.sprite?.[0] || data.phase === 1 || data.phase === 2)) {
        timer = setTimeout(refresh, Math.max(1, Math.ceil(step?.remaining ?? 700)));
    }
}

export function finishBirth() {
    const done = busyBirth;
    busyBirth = null;
    queued = null;
    held = null;
    player?.reset(clock());
    done?.();
}

export function react(name, done) {
    if (done) {
        busyBirth = done;
        if (data?.active && ![1, 2].includes(data.active.artVersion)) { finishBirth(); return; }
    }
    if (paused || motion.matches) {
        if (done) finishBirth();
        else if (player && !paused) {
            // Keep a still reaction pose until the next user action.
            const clip = player.program.clips.find(item => item.id === name);
            if (clip) held = { key: clip.track.keys[1], remaining: Infinity, x: 0, left: false };
            refresh();
        }
        return;
    }
    if (player) player.trigger(name, clock());
    else queued = name;
    refresh();
}

export function setScene(view, page, engine) {
    data = view;
    scenePage = page;
    active = !!view && (page === "garden" || page === "emerging");
    const child = view?.active;
    const id = child ? [child.id, child.artVersion, child.appearance, child.seed, child.personality].join("/") : "";
    if (id !== identity) {
        player = null;
        held = null;
        queued = null;
        identity = id;
        requested = "";
    }
    if (child && active && requested !== id && engine && [1, 2].includes(child.artVersion)) {
        requested = id;
        const query = ["motion", child.artVersion, child.appearance, child.personality, child.seed, 0].join(" ");
        engine(["", ""], query).then(packet => {
            if (id !== identity) return;
            player = new Player(loadProgram(packet), clock());
            if (queued && active) player.trigger(queued, clock());
            queued = null;
            refresh();
        }).catch(() => {
            if (id !== identity) return;
            requested = "";
            if (busyBirth) finishBirth();
        });
    }
    if (!active) {
        clearTimeout(timer);
        player?.reset(clock());
        held = null;
    } else refresh();
}

export function setPaused(value) {
    paused = value;
    held = null;
    player?.reset(clock());
    if (busyBirth) finishBirth();
    refresh();
}
document.addEventListener("visibilitychange", () => {
    clearTimeout(timer);
    player?.reset(clock());
    held = null;
    queued = null;
    if (busyBirth && scenePage === "emerging") finishBirth();
    refresh();
});
motion.addEventListener("change", () => setPaused(paused));

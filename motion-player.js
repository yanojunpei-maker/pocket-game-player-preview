// Clock adapter for the C++ key tracks. Each key is
// [clip, frame, durationMs, x, lift, facingLeft, effect].
export function compileTrack(keys) {
    let total = 0;
    const ends = keys.map(key => (total += key[2]));
    return { keys, ends, total };
}

export function loadProgram(packet) {
    if (!packet.clips?.length) throw new Error("missing-art");
    return {
        ...packet,
        ambient: compileTrack(packet.ambient),
        clips: packet.clips.map(clip => ({ ...clip, track: compileTrack(clip.track) })),
    };
}

function at(track, elapsed) {
    const t = Math.max(0, elapsed) % track.total;
    let lo = 0, hi = track.ends.length - 1;
    while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (track.ends[mid] <= t) lo = mid + 1;
        else hi = mid;
    }
    return { key: track.keys[lo], remaining: track.ends[lo] - t };
}

export class Player {
    constructor(program, now) {
        this.program = program;
        this.reset(now);
    }

    reset(now) {
        this.start = Math.floor(now);
        this.resumeElapsed = 0;
        this.action = null;
        this.last = this.start;
    }

    sample(now) {
        now = Math.floor(now); // Cursor uses whole monotonic milliseconds.
        if (now < this.last || now - this.last > this.program.resetGapMs) this.reset(now);
        this.last = now;
        if (this.action) {
            const elapsed = now - this.action.start;
            if (elapsed < this.action.track.total) {
                const step = at(this.action.track, elapsed);
                return { ...step, x: this.action.x, left: this.action.left };
            }
            // The finite track ends in an idle pose. Resume the suspended walk in place.
            this.start = this.action.start + this.action.track.total - this.resumeElapsed;
            this.action = null;
        }
        const step = at(this.program.ambient, now - this.start);
        return { ...step, x: step.key[3], left: step.key[5] };
    }

    trigger(name, now) {
        now = Math.floor(now);
        const current = this.sample(now);
        const next = this.program.clips.findIndex(clip => clip.id === name);
        if (next < 0) return false;
        const from = this.program.clips[this.action?.clip ?? current.key[0]];
        const guard = from.interruptAfter[next];
        if (guard < 0 || (this.action && now - this.action.start < guard)) return false;
        if (!this.action) this.resumeElapsed = now - this.start;
        this.action = { clip: next, track: this.program.clips[next].track, start: now, x: current.x, left: current.left };
        return true;
    }
}

export function paintPose(ctx, program, step, x, y, scale) {
    const [clip, frame, , , lift, , effect] = step.key;
    const pixels = program.clips[clip].pixels[frame];
    const left = step.left;
    x += step.x;
    y += lift;
    function dot(i, j, ink) {
        ctx.fillStyle = program.palette[ink];
        ctx.fillRect(x + (left ? 15 - i : i) * scale, y + j * scale, scale, scale);
    }
    for (let i = 0; i < 256; ++i) {
        if (pixels[i] !== "0") dot(i % 16, Math.floor(i / 16), Number(pixels[i]));
    }
    const part = program.effects[effect];
    if (part) part.rows.forEach((row, j) => {
        for (let i = 0; i < row.length; ++i) {
            if (row[i] !== "0") dot(part.x + i, part.y + j, Number(row[i]));
        }
    });
}

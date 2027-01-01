// The sounds of Chicxulub Impact: the engine, the sounds, and how loud each one is in each scene. Recordings: see sources.html
window.SOUND_FILES = {};
window.SOUND_DATA = (() => {
// Runs in an AudioWorklet, apart from the page. All clocks in here are real seconds
function engineModule() {
    const TAU = 2 * Math.PI, rnd = Math.random, clamp = (x, a, b) => Math.min(b, Math.max(a, x));
    const smooth = u => u * u * (3 - 2 * u);

    // Noise that falls by 3 dB per octave (Paul Kellet's economy filter)
    class Pink {
        constructor() { this.a = this.b = this.c = 0; }
        next() {
            const w = rnd() * 2 - 1;
            this.a = 0.99765 * this.a + w * 0.0990460;
            this.b = 0.96300 * this.b + w * 0.2965164;
            this.c = 0.57000 * this.c + w * 1.0526913;
            return (this.a + this.b + this.c + w * 0.1848) * 0.25;
        }
    }

    // State-variable filter; low and band are read after run()
    class Svf {
        constructor() { this.s1 = this.s2 = this.low = this.band = 0; }
        set(hz, q) {
            const g = Math.tan(Math.PI * clamp(hz, 10, sampleRate * 0.45) / sampleRate), k = 1 / q;
            this.k = k; this.a1 = 1 / (1 + g * (g + k)); this.a2 = g * this.a1; this.a3 = g * this.a2;
        }
        run(x) {
            const v3 = x - this.s2, v1 = this.a1 * this.s1 + this.a2 * v3, v2 = this.s2 + this.a2 * this.s1 + this.a3 * v3;
            this.s1 = 2 * v1 - this.s1; this.s2 = 2 * v2 - this.s2; this.band = v1; this.low = v2;
            return v2;
        }
        high(x) { this.run(x); return x - this.k * this.band - this.low; }
    }

    // A slow swell from 0 to 1 and back, each one a little different; starts and ends at 0, so it never jumps
    class Swell {
        constructor() { this.u = rnd(); this.len = 1; this.h = 1; }
        next(dt, period, uneven) {
            this.u += dt / (period * this.len);
            if (this.u >= 1) { this.u %= 1; this.len = 1 + uneven * (rnd() - 0.5) * 1.3; this.h = 1 - uneven * 0.75 * rnd(); }
            return this.h * smooth(this.u < 0.4 ? this.u / 0.4 : (1 - this.u) / 0.6);
        }
    }

    // Base of every machine: smoothed values, and a level that moves in the blend time
    class Machine {
        constructor(v) { this.goal = Object.assign({}, v); this.v = Object.assign({}, v); this.on = false; this.loud = this.loudNow = 1; this.quick = false; this.gain = 0; this.awake = false; }
        begin(dt, blend) {
            for (const k in this.goal) this.v[k] += (this.goal[k] - this.v[k]) * (1 - Math.exp(-dt / 0.04));
            this.g0 = this.gain;
            const to = this.on ? 1 : 0, step = dt / (this.quick ? 0.08 : Math.max(0.02, blend)); // quick: a mixer fader is moved by hand
            if (!this.awake) this.loudNow = this.loud;
            this.loud0 = this.loudNow;
            this.loudNow += Math.max(-3 * step, Math.min(3 * step, this.loud - this.loudNow));
            this.gain = to > this.gain ? Math.min(to, this.gain + step) : Math.max(to, this.gain - step);
            if (!this.on && this.gain === 0 && this.g0 === 0) { if (this.awake) { this.awake = false; this.sleep(); } return false; }
            if (!this.awake) { this.awake = true; Object.assign(this.v, this.goal); }
            return true;
        }
        sleep() {}
    }

    // Noise through filters: sea, wind, rumble, fire, flow
    class Noise extends Machine {
        constructor(v) {
            super(v);
            this.n = [new Pink(), new Pink(), new Pink()];
            this.lp = [[new Svf(), new Svf()], [new Svf(), new Svf()]]; this.hp = [new Svf(), new Svf()]; this.dc = [new Svf(), new Svf()];
            this.sw = [new Swell(), new Swell()]; this.a = [null, null];
        }
        process(out, size, dt) {
            const v = this.v, th = v.width / 100 * Math.PI / 2, mid = Math.cos(th), own = Math.sin(th), d = v.depth / 100;
            const drive = v.drive / 100, push = 1 + 9 * drive, s0 = this.sw[0].next(dt, v.period, v.uneven / 100), s1 = this.sw[1].next(dt, v.period, v.uneven / 100);
            const c = this.c || (this.c = new Float32Array(2048));
            for (let i = 0; i < size; i++) c[i] = this.n[2].next();
            for (let ch = 0; ch < 2; ch++) {
                const s = ch ? s0 + (s1 - s0) * v.width / 100 * 0.7 : s0, hz = v.tone * Math.pow(2, v.open * (s - 0.5));
                const [f1, f2] = this.lp[ch], hp = this.hp[ch], dc = this.dc[ch], n = this.n[ch], o = out[ch];
                f1.set(hz, 0.541); f2.set(hz, 1.307 + v.edge / 100 * 10); hp.set(Math.min(v.low, hz * 0.8), 0.707); dc.set(20, 0.707);
                const norm = 1.15 / Math.sqrt(0.6 + Math.log2(Math.max(1.2, Math.min(hz, 12000) / Math.max(v.low, 18)))) / (1 + v.edge / 100 * 1.2);
                const a1 = (1 - d + d * s * 1.5) * norm, a0 = this.a[ch] === null ? a1 : this.a[ch];
                for (let i = 0; i < size; i++) {
                    let x = hp.high(f2.run(f1.run(mid * c[i] + own * n.next()))) * 1.6 * (a0 + (a1 - a0) * i / size);
                    if (drive > 0.001) { const y = x * push * 2; x = x * (1 - drive) + drive * 0.5 * dc.high(Math.tanh(y + 0.35)); }
                    o[i] = x;
                }
                this.a[ch] = a1;
            }
        }
        sleep() { this.a = [null, null]; }
    }

    // Many short sounds at random moments: crackles, hail, stones, branches
    class Grains extends Machine {
        constructor(v) {
            super(v);
            this.wait = 0; this.gust = new Swell();
            this.list = Array.from({ length: 64 }, () => ({ on: false, f: new Svf() }));
        }
        process(out, size, dt) {
            const v = this.v, b = v.bursts / 100, [L, R] = out;
            L.fill(0, 0, size); R.fill(0, 0, size);
            const rate = v.density * (1 - b + b * 2.4 * Math.pow(this.gust.next(dt, 1.7, 1), 2)), ring = v.ring / 100;
            this.wait -= dt * rate;
            while (this.wait < 0) {
                this.wait -= Math.log(1 - rnd());
                const g = this.list.find(x => !x.on);
                if (!g) continue;
                const hz = clamp(v.pitch * Math.pow(2, (rnd() - 0.5) * 2 * v.spread), 25, 15000), q = 0.7 + ring * 14, len = v.length / 1000 * (0.4 + 1.2 * rnd());
                const pan = (rnd() * 2 - 1) * v.width / 100, amp = Math.pow(rnd(), 1 + v.rare / 100 * 5);
                g.on = true; g.f.s1 = g.f.s2 = 0; g.f.set(hz, q);
                g.hit = (1 - 0.7 * ring) * amp / q * Math.sqrt(clamp(sampleRate * q / (3 * hz), 1, 900)) * 0.55; g.sing = ring * amp * 0.8;
                g.ph = 0; g.w = TAU * hz / sampleRate; g.env = 1; g.fall = Math.exp(-1 / (len / 3.5 * sampleRate));
                g.rise = 0; g.up = 1 / Math.max(6, 0.15 / hz * sampleRate); g.delay = rnd() * size | 0;
                g.l = Math.cos((pan + 1) * Math.PI / 4); g.r = Math.sin((pan + 1) * Math.PI / 4);
            }
            const norm = 0.9 / Math.sqrt(Math.max(1, v.density * v.length / 1000 * 0.35));
            for (const g of this.list) {
                if (!g.on) continue;
                for (let i = g.delay; i < size; i++) {
                    g.rise = Math.min(1, g.rise + g.up); g.env *= g.fall; g.ph += g.w;
                    g.f.run(rnd() * 2 - 1);
                    const x = (g.f.band * g.hit + Math.sin(g.ph) * g.sing) * g.env * g.rise * norm;
                    L[i] += x * g.l; R[i] += x * g.r;
                }
                g.delay = 0;
                if (g.env < 2e-4) g.on = false;
            }
        }
        sleep() { this.list.forEach(g => { g.on = false; }); this.wait = 0; }
    }

    // Grains that fall into water: a small tick as each one breaks the surface, then the bubble it traps, a short note that rises as it
    // closes. Small bubbles ring high (1 mm: about 3 kHz), big ones low
    class Drops extends Machine {
        constructor(v) {
            super(v);
            this.wait = 0; this.gust = new Swell();
            this.list = Array.from({ length: 96 }, () => ({ on: false, f: new Svf() }));
        }
        process(out, size, dt) {
            const v = this.v, b = v.bursts / 100, [L, R] = out;
            L.fill(0, 0, size); R.fill(0, 0, size);
            this.wait -= dt * v.density * (1 - b + b * 2.4 * Math.pow(this.gust.next(dt, 2.3, 1), 2));
            while (this.wait < 0) {
                this.wait -= Math.log(1 - rnd());
                const g = this.list.find(x => !x.on);
                if (!g) continue;
                const far = Math.pow(rnd(), 1 + v.rare / 100 * 4), hz = clamp(v.pitch * Math.pow(2, (rnd() - 0.5) * 2 * v.spread), 80, 14000), pan = (rnd() * 2 - 1) * v.width / 100;
                g.on = true; g.t = -(rnd() * size | 0) / sampleRate; g.far = far; g.f.s1 = g.f.s2 = 0; g.f.set(Math.min(15000, hz * 2.2), 0.8);
                g.tick = v.tick / 100 * far * 1.6; g.tickFall = 0.0012 + 0.002 * rnd();
                g.sing = rnd() < v.bubbles / 100 ? far * (0.4 + 0.6 * rnd()) : 0;       // not every grain traps one
                g.from = 0.004 + 0.022 * rnd() * Math.sqrt(1500 / hz); g.len = v.length / 1000 * (0.5 + rnd()) * Math.sqrt(1500 / hz);
                g.hz = hz; g.rise = v.rise * (0.4 + 1.2 * rnd()); g.ph = 0;
                g.l = Math.cos((pan + 1) * Math.PI / 4); g.r = Math.sin((pan + 1) * Math.PI / 4);
            }
            const norm = 0.9 / Math.sqrt(Math.max(1, v.density * v.length / 1000 * 0.5)), step = 1 / sampleRate;
            for (const g of this.list) {
                if (!g.on) continue;
                for (let i = 0; i < size; i++) {
                    g.t += step;
                    if (g.t < 0) continue;
                    let x = g.t < 0.03 ? g.f.run(rnd() * 2 - 1) * g.tick * Math.min(1, g.t / 0.0003) * Math.exp(-g.t / g.tickFall) : 0;
                    const u = g.t - g.from;
                    if (g.sing && u > 0) { g.ph += TAU * g.hz * Math.pow(2, g.rise * Math.min(1, u / g.len)) * step; x += Math.sin(g.ph) * g.sing * Math.min(1, u / 0.0008) * Math.exp(-u / g.len * 3.5) * 0.8; }
                    x *= norm; L[i] += x * g.l; R[i] += x * g.r;
                }
                if (g.t > g.from + g.len * 2.5 && g.t > 0.03) g.on = false;
            }
        }
        sleep() { this.list.forEach(g => { g.on = false; }); this.wait = 0; }
    }

    // Small animals that call: each voice has its own note, place and rhythm
    class Chirps extends Machine {
        constructor(v) {
            super(v);
            this.list = Array.from({ length: 16 }, (_, i) => ({ tune: rnd() * 2 - 1, pan: rnd() * 2 - 1, far: i ? 0.2 + 0.8 * rnd() * rnd() : 1, pace: 0.85 + 0.3 * rnd(), t: -rnd() * 2, ph: 0, a: 0 }));
        }
        process(out, size, dt) {
            const v = this.v, [L, R] = out, buzz = v.buzz / 100 * 1.8;
            L.fill(0, 0, size); R.fill(0, 0, size);
            this.list.forEach((c, k) => {
                const a0 = c.a, want = k < Math.round(v.voices) ? c.far : 0;
                c.a += (want - c.a) * (1 - Math.exp(-dt / 0.2));
                if (c.a < 1e-4 && want === 0) return;
                const w = TAU * v.pitch * Math.pow(2, c.tune * v.spread) / sampleRate, rate = v.rate * c.pace, pulses = Math.round(v.pulses), busy = pulses / rate;
                const pan = c.pan * v.width / 100, l = Math.cos((pan + 1) * Math.PI / 4), r = Math.sin((pan + 1) * Math.PI / 4);
                for (let i = 0; i < size; i++) {
                    c.t += 1 / sampleRate; c.ph += w;
                    if (c.t >= busy) c.t = -v.pause * (0.6 + 0.8 * rnd() * (1 + v.uneven / 50)) * c.pace;
                    if (c.t <= 0) continue;
                    const p = Math.sin(Math.PI * ((c.t * rate) % 1)), x = Math.sin(c.ph + buzz * Math.sin(c.ph)) * p * p * (a0 + (c.a - a0) * i / size);
                    L[i] += x * l; R[i] += x * r;
                }
                c.ph %= TAU;
            });
            const norm = 0.6 / Math.sqrt(Math.max(1, v.voices * 0.4));
            for (let i = 0; i < size; i++) { L[i] *= norm; R[i] *= norm; }
        }
    }

    // A tone that falls or rises for ever: nine octaves, loud in the middle, silent at both ends
    class Shepard extends Machine {
        constructor(v) { super(v); this.at = 0.56; this.ph = new Float64Array(9); this.old = null; }
        process(out, size, dt) {
            const v = this.v, [L, R] = out, from = this.at, to = from + dt / v.glide * (v.way < 0 ? -1 : 1), centre = Math.log2(v.centre / 32.7032);
            const levels = at => {
                const a = new Float64Array(9); let p = 1e-9;
                for (let k = 0; k < 9; k++) {
                    const t = at + k, d = (t - centre) / (v.octaves / 6.07), e = clamp(Math.min(t, 9 - t) * 2, 0, 1);
                    a[k] = Math.max(0, (Math.exp(-d * d / 2) - 0.01) / 0.99) * smooth(e); p += a[k] * a[k];
                }
                return a.map(x => x / Math.sqrt(p));
            };
            const a0 = this.old || levels(from), a1 = levels(to), h3 = v.third / 100, h5 = v.fifth / 100;
            L.fill(0, 0, size); R.fill(0, 0, size);
            for (let k = 0; k < 9; k++) {
                if (a0[k] < 1e-5 && a1[k] < 1e-5) continue;
                const w0 = TAU * 32.7032 * Math.pow(2, from + k) / sampleRate, w1 = TAU * 32.7032 * Math.pow(2, to + k) / sampleRate;
                let ph = this.ph[k];
                for (let i = 0; i < size; i++) {
                    const u = i / size; ph += w0 + (w1 - w0) * u;
                    L[i] += (Math.sin(ph) + h3 * Math.sin(3 * ph) + h5 * Math.sin(5 * ph)) * (a0[k] + (a1[k] - a0[k]) * u);
                }
                this.ph[k] = ph % TAU;
            }
            const s0 = Math.sin(TAU * from) * v.width / 100, s1 = Math.sin(TAU * to) * v.width / 100;
            for (let i = 0; i < size; i++) {
                const p = (s0 + (s1 - s0) * i / size + 1) * Math.PI / 4, x = L[i] * 0.35;
                L[i] = x * Math.cos(p); R[i] = x * Math.sin(p);
            }
            this.at = to; this.old = a1;
            // Past a full turn, each voice takes the place of its neighbour, and the phases follow
            if (to < 0) { this.at += 1; this.ph.copyWithin(0, 1, 9); this.ph[8] = 0; this.old = levels(this.at); }
            if (to >= 1) { this.at -= 1; this.ph.copyWithin(1, 0, 8); this.ph[0] = 0; this.old = levels(this.at); }
        }
        sleep() { this.old = null; }
    }

    // One single event: a body of noise that closes as it dies, a low tone under it, a crack at the start, a wash after it
    class Event extends Machine {
        constructor(v) { super(v); this.on = true; this.gain = 1; this.list = []; }
        fire(loud, own = {}) {
            Object.assign(this.v, this.goal);
            if (!this.on) { this.list.forEach(e => { e.kill = e.kill || Math.max(1e-6, smooth(this.gain)); }); this.on = true; this.gain = 1; } // it was fading out
            if (this.list.length > 4) this.list[this.list.length - 5].kill = 1;
            // age: how much of it is already over (s)
            this.list.push({ t: own.age || 0, from: own.age || 0, loud, side: own.pan || 0, v: Object.assign({}, this.goal, own), n: [new Pink(), new Pink(), new Pink()], f: [new Svf(), new Svf()], g: [new Svf(), new Svf()], h: [new Svf(), new Svf()], w: [new Svf(), new Svf()], k: [new Svf(), new Svf()], dc: [new Svf(), new Svf()], sh: [new Swell(), new Swell()], a: [null, null], ph: 0 });
        }
        busy() { return this.list.length > 0; }
        sleep() { this.list = []; }
        process(out, size, dt) {
            out[0].fill(0, 0, size); out[1].fill(0, 0, size);
            for (const e of this.list) {
                const v = e.v, th = v.width / 100 * Math.PI / 2, mid = Math.cos(th), own = Math.sin(th), rough = v.rough / 100, drive = v.drive / 100;
                const t0 = e.t, env = t => t < v.attack ? smooth(t / v.attack) : Math.exp(-(t - v.attack) / v.decay * 3);
                const washAt = v.attack * 1.1 + 0.02, wash = t => { const x = t / washAt; return v.wash / 100 * (x < 1 ? x * x * x : Math.exp(-(t - washAt) / v.decay * 2)); };
                const open = Math.min(1, t0 / Math.max(v.attack, 0.01)), close = Math.max(0, t0 - v.attack) / v.closing;
                const hz = v.end + (v.tone - v.end) * (v.attack > 0.3 ? 0.15 + 0.85 * open : 1) * Math.exp(-close);
                const low = Math.exp(-t0 / (v.decay * 0.6) * 3), crack = Math.exp(-t0 / 0.025), sw = [e.sh[0].next(dt, 0.28, 1), e.sh[1].next(dt, 0.28, 1)];
                const subHz = v.subHz * (1 + 0.8 * Math.exp(-t0 / 0.12)), pre = Math.min(1, v.attack > 0.3 ? open * open : 1);
                const c = this.c || (this.c = new Float32Array(2048));
                for (let i = 0; i < size; i++) c[i] = e.n[2].next();
                for (let ch = 0; ch < 2; ch++) {
                    e.f[ch].set(hz, 0.541); e.g[ch].set(hz, 1.307); e.h[ch].set(25, 0.707); e.w[ch].set(1800, 0.707); e.k[ch].set(1200, 0.707); e.dc[ch].set(20, 0.707);
                    const a1 = 1 - rough * (t0 > v.attack ? 1 : 0.5) + rough * sw[ch] * 1.6, a0 = e.a[ch] === null ? a1 : e.a[ch]; e.a[ch] = a1;
                    const norm = 1.9 / Math.sqrt(0.6 + Math.log2(Math.max(1.3, hz / 25)));
                    const loud = e.loud * Math.min(1, ch ? 1 + e.side : 1 - e.side);
                    let ph = e.ph;
                    for (let i = 0; i < size; i++) {
                        const t = t0 + i / sampleRate, n = mid * c[i] + own * e.n[ch].next();
                        ph += TAU * subHz / sampleRate;
                        let x = e.h[ch].high(e.g[ch].run(e.f[ch].run(n))) * norm * env(t) * (a0 + (a1 - a0) * i / size);
                        x += v.sub / 100 * 0.55 * Math.sin(ph) * low * pre * Math.min(1, t / 0.004);
                        if (drive > 0.001) x = x * (1 - drive) + drive * 0.6 * e.dc[ch].high(Math.tanh(x * (1 + 9 * drive) + 0.3));
                        x += e.w[ch].high(n) * wash(t) * 1.3;
                        if (crack > 1e-3) x += e.k[ch].high(n) * v.crack / 100 * 2.2 * crack * Math.min(1, t / 0.0006);
                        out[ch][i] += (e.kill ? x * e.kill * (1 - i / size) : x) * loud * (e.from ? Math.min(1, (t - e.from) / 0.05) : 1);
                    }
                    if (ch) e.ph = ph % TAU;
                }
                e.t += dt;
            }
            this.list = this.list.filter(e => !e.kill && e.t < e.v.attack + e.v.decay * 4);
        }
    }

    // A room: eight delays that feed each other (Hadamard matrix), high notes fade faster. From Shepard Tone, wet sound only
    class Reverb {
        constructor() {
            const samples = ms => Math.round(ms * sampleRate / 1000);
            this.size = 2; while (this.size < samples(145)) this.size *= 2;
            this.lines = [57.8, 67.1, 75.2, 85.5, 95.6, 109.1, 121.9, 136.8].map((ms, i) => ({ data: new Float32Array(this.size), length: samples(ms), low: 0, turn: i / 8, rate: 0.11 + 0.037 * i, gain: null, damp: 0 }));
            this.smears = [[4.7, 7.9, 12.3, 19.1], [5.3, 8.3, 13.1, 17.9]].map(s => s.map(ms => ({ data: new Float32Array(samples(ms)), at: 0 })));
            this.at = 0; this.cut = [0, 0]; this.side = [0, 0]; this.x = new Float64Array(8); this.level = null; this.quiet = 0; this.awake = false;
        }
        process(L, R, size, decay, loud) {
            if (!this.awake) { if (!loud) return; this.awake = true; }
            const mask = this.size - 1, x = this.x, lines = this.lines, swing = 0.0008 * sampleRate;
            let loss = 0;
            for (const line of lines) {
                const low = Math.pow(10, -3 * line.length / sampleRate / decay), high = Math.pow(low, 5), damp = (1 - high / low) / (1 + high / low);
                if (line.gain === null) { line.gain = low; line.damp = damp; }
                line.gs = (low - line.gain) / size; line.ds = (damp - line.damp) / size; loss += (1 - low * low) / 8;
                const sw = t => line.length + swing * Math.sin(TAU * t), next = line.turn + line.rate * size / sampleRate;
                line.read = sw(line.turn); line.drift = (sw(next) - line.read) / size; line.turn = next % 1;
            }
            const level = 1.15 * Math.sqrt(loss), ls = this.level === null ? 0 : (level - this.level) / size;
            if (this.level === null) this.level = level;
            const hp = 1 - Math.exp(-TAU * 35 / sampleRate), side = this.side; let peak = 0;
            for (let i = 0; i < size; i++) {
                for (let c = 0; c < 2; c++) {
                    const inp = c ? R[i] : L[i];
                    this.cut[c] += hp * (inp - this.cut[c]);
                    let v = inp - this.cut[c];
                    for (const s of this.smears[c]) { const old = s.data[s.at], into = v + 0.6 * old; s.data[s.at] = into; v = old - 0.6 * into; if (++s.at === s.data.length) s.at = 0; }
                    side[c] = v;
                }
                let left = 0, right = 0;
                for (let k = 0; k < 8; k++) {
                    const line = lines[k], back = this.at - (line.read + line.drift * i) + this.size, j = Math.floor(back), f = back - j;
                    const y = line.data[j & mask] * (1 - f) + line.data[(j + 1) & mask] * f;
                    line.gain += line.gs; line.damp += line.ds; line.low = (1 - line.damp) * y + line.damp * line.low;
                    x[k] = line.gain * line.low;
                    if (k & 1) right += k & 2 ? -y : y; else left += k & 2 ? -y : y;
                }
                for (let step = 1; step < 8; step *= 2) for (let k = 0; k < 8; k++) { if (k & step) continue; const p = x[k], q = x[k + step]; x[k] = p + q; x[k + step] = p - q; }
                for (let k = 0; k < 8; k++) lines[k].data[this.at] = x[k] * 0.35355339 + side[k & 1] * 0.5;
                this.at = (this.at + 1) & mask; this.level += ls;
                peak = Math.max(peak, Math.abs(left), Math.abs(right));
                L[i] = left * this.level; R[i] = right * this.level;
            }
            this.quiet = peak < 1e-6 && !loud ? this.quiet + size : 0;
            if (this.quiet > sampleRate / 2) { lines.forEach(l => { l.data.fill(0); l.low = 0; }); this.smears.forEach(s => s.forEach(d => d.data.fill(0))); this.awake = false; this.quiet = 0; }
        }
    }

    const TYPES = { noise: Noise, grains: Grains, drops: Drops, chirps: Chirps, shepard: Shepard, event: Event };
    class Lab extends AudioWorkletProcessor {
        constructor() {
            super();
            this.all = new Map(); this.blend = 2; this.decay = 6; this.decayNow = 6; this.meter = false; this.turns = 0; this.room = new Reverb();
            this.buf = [new Float32Array(2048), new Float32Array(2048)]; this.send = [new Float32Array(2048), new Float32Array(2048)];
            this.port.onmessage = e => this.receive(e.data);
        }
        receive(m) {
            if (m.make) m.make.forEach(x => this.all.set(x.id, new TYPES[x.type](x.v)));
            if (m.id) {
                const x = this.all.get(m.id);
                if (m.v) Object.assign(x.goal, m.v);
                if ('on' in m) { x.on = m.on; x.loud = m.loud ?? 1; x.quick = !!m.quick; }
                if (m.fire) { x.fire(m.loud ?? 1, m.own); x.id = m.id; x.shot = m.fire; }
            }
            if (m.id && 'side' in m) { const x = this.all.get(m.id); if (!x.place) x.place = { side: m.side, back: m.back, l: 0, r: 0 }; x.to = m; }
            if ('meter' in m) this.meter = m.meter;
            if (m.blend) this.blend = m.blend;
            if (m.decay) this.decay = m.decay;
            if (m.hush) this.all.forEach(x => { if (x.fire) x.list = []; });
        }
        process(inputs, outputs) {
            const L = outputs[0][0], R = outputs[0][1] || L, size = L.length, dt = size / sampleRate, [bl, br] = this.buf, [sl, sr] = this.send, input = inputs[0];
            let loud = false;
            for (let i = 0; i < size; i++) { const a = input[0] ? input[0][i] : 0; sl[i] = a; sr[i] = input[1] ? input[1][i] : a; if (a !== 0) loud = true; }
            for (const m of this.all.values()) {
                if (m.busy && !m.busy()) { if (m.shot) { this.port.postMessage({ end: m.id, shot: m.shot }); m.shot = 0; } continue; }
                const s0 = m.v.level, r0 = m.v.reverb;
                if (!m.begin(dt, this.blend)) { m.v.level = m.goal.level; continue; }
                m.process(this.buf, size, dt);
                const lev = (x, g) => Math.pow(x / 100, 2) * smooth(g), a0 = lev(s0, m.g0) * m.loud0, a1 = lev(m.v.level, m.gain) * m.loudNow, w0 = r0 / 100, w1 = m.v.reverb / 100;
                // Its direction: louder on its side (-1 left to 1 right), and duller from behind (0 to 1)
                if (m.place) {
                    const p = m.place, k = 1 - Math.exp(-dt / 0.05), s0 = p.side; p.side += (m.to.side - p.side) * k; p.back += (m.to.back - p.back) * k;
                    const l0 = Math.sqrt(1 - s0), l1 = Math.sqrt(1 - p.side), r0 = Math.sqrt(1 + s0), r1 = Math.sqrt(1 + p.side), c = 1 - 0.75 * p.back;
                    for (let i = 0; i < size; i++) { const u = i / size; p.l += (bl[i] - p.l) * c; p.r += (br[i] - p.r) * c; bl[i] = p.l * (l0 + (l1 - l0) * u); br[i] = p.r * (r0 + (r1 - r0) * u); }
                }
                if (this.meter) { let p = 0; for (let i = 0; i < size; i++) p += bl[i] * bl[i] + br[i] * br[i]; m.sum = (m.sum || 0) + p / 2 / size * a1 * a1; }
                for (let i = 0; i < size; i++) {
                    const u = i / size, a = a0 + (a1 - a0) * u, w = w0 + (w1 - w0) * u, x = bl[i] * a, y = br[i] * a;
                    L[i] += x; R[i] += y; sl[i] += x * w; sr[i] += y * w;
                }
                if (m.v.reverb > 0.01) loud = true;
            }
            if (this.meter && ++this.turns >= 24) {       // about every 64 ms: the level of each sound (mean square)
                const levels = {}; for (const [id, m] of this.all) { levels[id] = (m.sum || 0) / this.turns; m.sum = 0; }
                this.port.postMessage({ levels }); this.turns = 0;
            }
            this.decayNow += (this.decay - this.decayNow) * 0.02;
            this.room.process(sl, sr, size, this.decayNow, loud);
            if (this.room.awake) for (let i = 0; i < size; i++) { L[i] += sl[i]; R[i] += sr[i]; }
            return true;
        }
    }
    registerProcessor('lab', Lab);
}
// How much of the night is heard with the Sun at this height (deg): 0 by day, 1 at night
const darkAt = sun => { const u = Math.min(1, Math.max(0, (4 - sun) / 12)); return u * u * (3 - 2 * u); };
// Gain that brings a recording to the same loudness as the others
function matched(b) {
    const x = b.getChannelData(0), size = Math.round(b.sampleRate / 20), loud = []; let peak = 1e-6;
    for (let at = 0; at + size <= x.length; at += size) { let sum = 0; for (let i = at; i < at + size; i++) { sum += x[i] * x[i]; peak = Math.max(peak, Math.abs(x[i])); } loud.push(Math.sqrt(sum / size)); }
    loud.sort((a, c) => a - c);
    return Math.min(0.13 / Math.max(1e-6, loud[Math.floor(loud.length * 0.9)] || 1e-6), 1 / peak, 64);
}
// A part of a recording (s); with a blend (s), its end is mixed into its beginning, so that it loops
function cutPart(ctx, b, start, length, blend) {
    const sr = b.sampleRate, from = Math.min(Math.round(start * sr), Math.max(0, b.length - Math.round(0.2 * sr))), total = Math.max(64, Math.min(b.length - from, Math.round(length * sr)));
    const fade = Math.min(Math.round(blend * sr), total >> 1), size = total - fade, out = ctx.createBuffer(2, size, sr), edge = Math.min(Math.round(0.008 * sr), size >> 2);
    for (let ch = 0; ch < 2; ch++) {
        const x = b.getChannelData(Math.min(ch, b.numberOfChannels - 1)), y = out.getChannelData(ch);
        y.set(x.subarray(from, from + size));
        for (let i = 0; i < fade; i++) { const u = (i + 0.5) / fade * Math.PI / 2; y[i] = x[from + i] * Math.sin(u) + x[from + size + i] * Math.cos(u); }
        if (!blend) for (let i = 0; i < edge; i++) { if (from) y[i] *= i / edge; y[size - 1 - i] *= i / edge; }
    }
    return out;
}
return Object.assign({"MACHINES":[{"id":"sea","name":"Sea","type":"noise","presets":[{"v":{"level":72,"tone":260,"low":24,"edge":0,"depth":45,"period":11,"uneven":70,"open":1,"drive":45,"width":90,"reverb":30}}]},{"id":"air","name":"Air and wind","type":"noise","presets":[{"v":{"level":34,"tone":900,"low":120,"edge":4,"depth":45,"period":12,"uneven":80,"open":1.2,"drive":0,"width":100,"reverb":15}}]},{"id":"rumble","name":"Rumble","type":"noise","presets":[{"v":{"level":56,"tone":75,"low":22,"edge":0,"depth":70,"period":0.22,"uneven":90,"open":0.8,"drive":35,"width":45,"reverb":15}}]},{"id":"flow","name":"Debris flow","type":"noise","presets":[{"v":{"level":78,"tone":900,"low":26,"edge":0,"depth":70,"period":0.5,"uneven":90,"open":1.6,"drive":55,"width":100,"reverb":20}}]},{"id":"hail","name":"Falling grains","type":"grains","presets":[{"v":{"level":46,"density":120,"pitch":1100,"spread":1,"length":14,"ring":5,"rare":50,"bursts":35,"width":100,"reverb":10}}]},{"id":"plops","name":"Grains into water","type":"drops","presets":[{"v":{"level":52,"density":150,"pitch":2600,"spread":1.1,"length":22,"rise":0.35,"bubbles":45,"tick":55,"rare":55,"bursts":30,"width":100,"reverb":1.2}}]},{"id":"frogs","name":"Frogs","type":"chirps","presets":[{"v":{"level":30,"voices":5,"pitch":733,"spread":0.15,"pulses":1,"rate":7.27,"pause":1.8,"uneven":60,"buzz":5,"width":100,"reverb":20}}]}],"EVENTS":[{"id":"jolt","name":"First jolt","type":"event","presets":[{"v":{"level":66,"attack":0.004,"decay":1.6,"tone":900,"end":70,"closing":0.64,"sub":70,"subHz":46,"crack":25,"rough":40,"wash":0,"drive":40,"width":40,"reverb":40}}]},{"id":"blast","name":"Air blast","type":"event","presets":[{"v":{"level":86,"attack":0.003,"decay":22.1,"tone":12000,"end":30,"closing":12.02,"sub":90,"subHz":30,"crack":62,"rough":59,"wash":0,"drive":56,"width":80,"reverb":33}}]},{"id":"wave","name":"Giant wave","type":"event","presets":[{"v":{"level":76,"attack":9,"decay":28,"tone":1500,"end":150,"closing":11.2,"sub":50,"subHz":28,"crack":0,"rough":30,"wash":25,"drive":40,"width":100,"reverb":30}}]},{"id":"block","name":"One block","type":"event","presets":[{"v":{"level":60,"attack":0.02,"decay":1.6,"tone":220,"end":50,"closing":0.64,"sub":70,"subHz":40,"crack":0,"rough":40,"wash":0,"drive":20,"width":30,"reverb":75}}]}],"MOMENTS":[{"name":"Day","on":{"sea":0.1,"air":0.2},"play":{"135561":{"loud":0.07,"loop":1},"210540":{"loud":0.06,"loop":1},"434675":{"loud":0.09,"loop":1},"536915":{"loud":0.03,"loop":1}}},{"name":"Night","on":{"sea":0.13,"air":0.36,"frogs":0.86},"play":{"387868":{"loud":0.1,"loop":1}}},{"name":"Flash","on":{"sea":0.13,"air":0.24},"play":{"387924":{"loud":0.65,"loop":1},"maple17":{"loud":0.13,"loop":1},"maple10":{"loud":0.38,"loop":1}}},{"name":"Shaking","on":{"sea":0.13,"rumble":0.42},"fire":"jolt","play":{"387924":{"loud":1.05,"loop":1},"389303":{"loud":0.08,"at":4,"again":9},"648668":{"loud":0.32,"at":0.3,"from":4.8,"length":15,"again":5},"maple17":{"loud":0.28,"loop":1},"maple10":{"loud":0.45,"loop":1}}},{"name":"First grains","on":{"air":0.35,"rumble":0.6,"hail":0.65,"flow":0.15},"play":{"387924":{"loud":0.94,"loop":1},"389303":{"loud":0.17,"at":1,"again":8},"maple17":{"loud":0.25,"loop":1},"maple10":{"loud":0.4,"loop":1}}},{"name":"Ejecta and flow","on":{"air":0.35,"hail":0.33},"play":{"147239":{"loud":0.47,"loop":1},"320788":{"loud":0.4,"loop":1,"from":6,"length":29},"675730":{"loud":1.37,"loop":1}}},{"name":"After the burial","on":{"air":0.2,"rumble":0.35,"hail":0.41,"block":1.66},"play":{"320788":{"loud":0.12,"loop":1,"from":6,"length":29},"361401":{"loud":0.3,"loop":1,"from":4,"length":30},"648668":{"loud":0.39,"again":8}},"back":{"block":[10,20]}},{"name":"Waves","on":{"air":0.35,"rumble":0.5,"sea":0.3,"plops":0.32,"wave":1.15},"play":{"202898":{"loud":0.41,"loop":1},"376794":{"loud":0.47,"loop":1},"376799":{"loud":0.21,"loop":1}}}],"SAMPLES":{"Insects at night":[[210540,"Sclolex","Crickets",38,"",1,45]],"Frogs":[[135561,"felix.blume","Toads and frogs in a pond",60,"",1,45],[387868,"Danjocross","Frogs and toads, spring night",295,"",1,45]],"Cicadas, daytime":[[434675,"fraska2","Cicadas in a pine forest",42,"",1,45],[536915,"felix.blume","Cicadas, South of France",3600,"",1,45]],"Sea and waves":[[376799,"amholma","Waves into rocks 1",24,"",1,65],[376794,"amholma","Waves into rocks 3",87,"",1,65]],"Fire":[["maple10","NPS, Jennifer Jerrett","Wildfire, 10 am",60,"",1,55],["maple17","NPS, Jennifer Jerrett","Wildfire, late afternoon",60,"",1,55],[387924,"Aegersum","Massive fire, no crackle",20,"",1,55]],"Water, grains falling in":[[202898,"jongrubbs","Hard rain in a puddle",19,"",1,55]],"Debris flow":[[147239,"MatiasEzcurra","Mud and rocks river",135,"",1,60],[675730,"craigsmith","Volcano and lava flow, old film",26,"",1,60]],"Stones and wood":[[389303,"AlanCat","Rocks falling down a cliff",17,"",0,65]],"Thunder, blast and earthquake":[[648668,"Bansemer","Distant thunder, dry",210,"",0,70],[361401,"richwise","Distant thunder",427,"",0,70],[320788,"Kostrava","Distant explosions",64,"",0,65]]},"KEPT":{"135561":{},"147239":{"tone":4991},"202898":{"tone":2728},"210540":{},"320788":{"level":89.1},"361401":{},"376794":{"tone":3932,"tuning":-12},"376799":{"level":33.6,"tone":1429,"tuning":-15},"387868":{},"389303":{"tuning":-9},"648668":{},"675730":{}},"OPENING":{"id":"block","loud":1},"DAY":0,"NIGHT":1}, { engineModule, darkAt, matched, cutPart });
})();

/* cuceu — what every page shares: saved settings, light and dark, the clock, and
   where the station lives. Loaded in the <head>, so the theme is right before
   anything is painted. Raise the ?v= in every page when this changes. */
'use strict';

const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');

// ── SAVED SETTINGS ───────────────────────────────────────────
const CuceuStore = {
    get(key, fallback = null) {
        try { const raw = localStorage.getItem(key); return raw === null ? fallback : JSON.parse(raw); }
        catch { return fallback; }
    },
    set(key, value) {
        try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* storage full or blocked */ }
    },
};

// ── LIGHT AND DARK ───────────────────────────────────────────
// html.dark, remembered as 'cuceu-theme' ('dark' | 'light'), else the system's
// choice. Any <button data-theme-toggle> switches it. A page that never changes
// (TV) opts out with <html data-theme="fixed">.
const CuceuTheme = (() => {
    const KEY = 'cuceu-theme', root = document.documentElement;
    const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
    const SUN = svg('<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>');
    const MOON = svg('<path d="M21 12.8A9 9 0 1 1 11.2 3 7 7 0 0 0 21 12.8z"/>');

    const isDark = () => root.classList.contains('dark');
    function wanted() {
        let saved = null;
        try { saved = localStorage.getItem(KEY); } catch { /* blocked */ }
        return saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    function apply(dark = wanted()) {
        if (root.dataset.theme === 'fixed') return;
        root.classList.toggle('dark', dark);
        document.querySelectorAll('[data-theme-toggle]').forEach(b => {
            b.innerHTML = dark ? SUN : MOON;
            b.setAttribute('aria-label', dark ? 'Switch to light' : 'Switch to dark');
        });
        document.dispatchEvent(new CustomEvent('cuceu-theme', { detail: { dark } }));
    }
    function toggle() {
        const dark = !isDark();
        try { localStorage.setItem(KEY, dark ? 'dark' : 'light'); } catch { /* blocked */ }
        fadeTo(() => apply(dark));
    }

    apply();
    document.addEventListener('DOMContentLoaded', () => {
        apply();
        document.querySelectorAll('[data-theme-toggle]').forEach(b => b.addEventListener('click', toggle));
    });
    window.addEventListener('pageshow', e => { if (e.persisted) apply(); });      // came back with the Back button
    window.addEventListener('storage', e => { if (e.key === KEY) apply(); });     // switched in another tab
    return { isDark };
})();

// ── FADES ────────────────────────────────────────────────────
let fading = null;                     // the cross-fade that's running
function follow(fade) {
    fading = fade;
    fade.finished.catch(() => {}).then(() => { if (fading === fade) fading = null; });
}

/* change the page inside one soft cross-fade; where that isn't supported it
   simply changes */
function fadeTo(change) {
    if (document.startViewTransition && !CALM.matches) follow(document.startViewTransition(change));
    else change();
}

/* a page reached through the fade is already on screen, so it skips its intro */
window.addEventListener('pagereveal', e => {
    if (!e.viewTransition) return;
    document.documentElement.classList.add('arrived');
    follow(e.viewTransition);
});

/* While a fade runs, the browser gives every click to <html>. So a click ends
   the fade and goes to whatever is under it. */
document.addEventListener('click', e => {
    if (!fading || e.target !== document.documentElement) return;
    const { clientX: x, clientY: y } = e;
    fading.skipTransition();
    requestAnimationFrame(() => document.elementFromPoint(x, y)?.closest('a, button, label')?.click());
}, true);

// ── CLOCK ────────────────────────────────────────────────────
// "SAT / 16.54.12", or "16.54" on a phone either way up, in every .clock
document.addEventListener('DOMContentLoaded', () => {
    const DAYS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
    const clocks = document.querySelectorAll('.clock'), two = n => String(n).padStart(2, '0');
    const small = window.matchMedia('(max-width:760px), (max-height:500px)');
    if (!clocks.length) return;
    const tick = () => {
        const n = new Date(), hm = `${two(n.getHours())}.${two(n.getMinutes())}`;
        const text = small.matches ? hm : `${DAYS[n.getDay()]} / ${hm}.${two(n.getSeconds())}`;
        clocks.forEach(c => { c.textContent = text; });
    };
    tick();
    setInterval(tick, 1000);
});

// ── THE STATION ──────────────────────────────────────────────
const CuceuStation = (() => {
    const base = 'https://stream.cuceu.co.uk';
    // over https the visuals come through the tunnel; served from the Mac itself
    // (localhost or the home network), ask the video server directly
    const tv = location.protocol === 'https:'
        ? 'https://tv.cuceu.co.uk/live/tv/index.m3u8'
        : `http://${location.hostname}:8888/live/tv/index.m3u8`;
    const ask = (path, ms = 6000) => fetch(`${base}/${path}?t=${Date.now()}`, { signal: AbortSignal.timeout(ms) })
        .then(r => { if (!r.ok) throw new Error(r.status); return r; });

    return {
        tv,
        stream: () => `${base}/stream.mp3?t=${Date.now()}`,
        /* the track on air, or null when the radio is off */
        async track() {
            try {
                const source = (await (await ask('status-json.xsl')).json()).icestats.source;
                const s = Array.isArray(source) ? source[0] : source;
                return s ? s.title || 'Live' : null;
            } catch { return null; }
        },
        async artwork() {
            try { const u = (await (await ask('artwork.txt')).text()).trim(); return u.startsWith('http') ? u : ''; }
            catch { return ''; }
        },
        async history() {
            try { const d = await (await ask('history.json')).json(); return Array.isArray(d) ? d.filter(Boolean) : []; }
            catch { return []; }
        },
        async tvLive() {
            try { return (await fetch(tv, { cache: 'no-store', signal: AbortSignal.timeout(6000) })).ok; }
            catch { return false; }
        },
    };
})();

import { drawTopo, loadTopoImages, fitScale } from '/js/modules/topoDraw.js';

const $ = (id) => document.getElementById(id);
const canvas = $('canvas');
const overlay = $('overlay');
const viewport = $('viewport');
const stage = $('stage');
const editor = document.querySelector('.editor');
const jsonBox = $('json');

const DRAFT_KEY = 'topoEditorDraft';
const MAX_CANVAS = 8192; // longest canvas side, to stay inside browser limits
const FLAGS = {
    'england': 'en', 'scotland': 'sco', 'wales': 'wa', 'ireland': 'ie', 'spain': 'es', 'portugal': 'pt',
    'italy': 'it', 'usa': 'us', 'norway': 'no', 'canada': 'ca', 'hongkong': 'cn', 'greece': 'gr',
    'france': 'fr', 'switzerland': 'ch', 'belgium': 'be'
};
const POINT_KEYS = { belay: 'belayPosition', label: 'labelPosition', anchor: 'anchor' };
const PART_ORDER = { pitch: ['belay', 'label'], descent: ['anchor', 'label', 'path'] };
const LAYER_OF = { route: 'route', alt: 'alternatives', descent: 'descent' };

let topo = null;
let climbFile = null; // the whole {climbData, topoData} of an opened climb
let dataJsonLastUpdate = null; // data.json's top-level stamp, as loaded
let majorStamp = null; // "now" fixed when a change turns major, so every copy agrees
let imagesMade = false; // Download topo images was used for this climb
let base = null; // that climb's topo and lastUpdate as opened, to judge the new lastUpdate against
let images = null;
let localImage = null; // object URL of a picked file, drawn in place of topo.image
let imageLoad = 0;
let sel = null; // { kind: 'route'|'pitch'|'descent'|'alt', index, part: 'path'|'belay'|'label'|'anchor', point }
let behindFrom = null; // the path point a Behind stretch starts at, waiting for its end to be clicked
let tool = 'select';
let crop = null; // { x0, y0, x1, y1 } in photo pixels, as dragged
let cropDrag = false;
let zoom = 1;
let baseScale = 1;
let undoStack = [];
let redoStack = [];
let typingIn = null; // consecutive edits to one field share an undo step
let drag = null;
let pan = null;
let pinch = null;
let spaceDown = false;
const pointers = new Map();

const scale = () => baseScale * zoom;
const isPoint = (p) => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]);
const sameItem = (a, b) => a && b && a.kind === b.kind && a.index === b.index;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const layers = () => Object.fromEntries([...document.querySelectorAll('[data-layer]')].map((c) => [c.dataset.layer, c.checked]));

function el(tag, attrs = {}, ...children) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
        if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
        else if (k === 'class') e.className = v;
        else if (k === 'value') e.value = v;
        else if (v !== false && v !== null && v !== undefined) e.setAttribute(k, v === true ? '' : v);
    }
    e.append(...children.filter((c) => c !== null && c !== undefined));
    return e;
}

/** DATA ACCESS **/
function blankTopo(image = '', flag = '') {
    return { image, flag, title: '', belaySize: 24, route: [], pitches: [], decent: [] };
}

function normalise(t) {
    const out = structuredClone(t);
    if (!Array.isArray(out.route)) out.route = [];
    if (!Array.isArray(out.pitches)) out.pitches = [];
    if (!Array.isArray(out.decent)) out.decent = [];
    return out;
}

function itemOf(kind, index) {
    if (kind === 'route') return topo;
    if (kind === 'pitch') return topo.pitches[index];
    if (kind === 'descent') return topo.decent[index];
    return topo.alternatives[index];
}

const pathKey = (kind) => (kind === 'descent' ? 'path' : 'route');

function pathOf(s) {
    const item = itemOf(s.kind, s.index);
    if (!Array.isArray(item[pathKey(s.kind)])) item[pathKey(s.kind)] = [];
    return item[pathKey(s.kind)];
}

// Stretches drawn faded as behind the rock: [from, to] point indexes, kept as routeBehind / pathBehind
const behindKey = (kind) => pathKey(kind) + 'Behind';

function behindOf(s) {
    const ranges = itemOf(s.kind, s.index)[behindKey(s.kind)];
    return Array.isArray(ranges) ? ranges : [];
}

function setBehind(s, ranges) {
    const item = itemOf(s.kind, s.index);
    if (ranges.length) item[behindKey(s.kind)] = ranges;
    else delete item[behindKey(s.kind)];
}

// Merges overlapping stretches and drops any shorter than one segment
function tidyBehind(s, ranges) {
    const max = pathOf(s).length - 1;
    const out = [];
    ranges
        .map(([a, b]) => [clamp(Math.min(a, b), 0, max), clamp(Math.max(a, b), 0, max)])
        .filter(([a, b]) => b > a)
        .sort((x, y) => x[0] - y[0])
        .forEach(([a, b]) => {
            const prev = out[out.length - 1];
            if (prev && a <= prev[1]) prev[1] = Math.max(prev[1], b);
            else out.push([a, b]);
        });
    setBehind(s, out);
}

// Keeps stretches on the same points as one is inserted (by 1) or deleted (by -1) at `at`
function shiftBehind(s, at, by) {
    const moved = (i) => (by > 0 ? (i >= at ? i + 1 : i) : (i > at ? i - 1 : i));
    tidyBehind(s, behindOf(s).map(([a, b]) => [moved(a), moved(b)]));
}

function getPoint(s) {
    if (s.part === 'path') return pathOf(s)[s.point];
    return itemOf(s.kind, s.index)[POINT_KEYS[s.part]];
}

function setPoint(s, xy) {
    if (s.part === 'path') pathOf(s)[s.point] = xy;
    else itemOf(s.kind, s.index)[POINT_KEYS[s.part]] = xy;
}

function partFilled(kind, index, part) {
    const item = itemOf(kind, index);
    if (part === 'path') return Array.isArray(item[pathKey(kind)]) ? item[pathKey(kind)].length : 0;
    return isPoint(item[POINT_KEYS[part]]);
}

// Every grabbable point on a visible layer
function handles() {
    const show = layers();
    const list = [];
    const add = (kind, index, part, xy, point = null) => {
        if (isPoint(xy)) list.push({ kind, index, part, point, x: xy[0], y: xy[1] });
    };
    if (show.route) topo.route.forEach((p, i) => add('route', 0, 'path', p, i));
    topo.pitches.forEach((p, i) => {
        if (show.belays) add('pitch', i, 'belay', p.belayPosition);
        if (show.labels) add('pitch', i, 'label', p.labelPosition);
    });
    if (show.descent) {
        topo.decent.forEach((d, i) => {
            add('descent', i, 'anchor', d.anchor);
            if (show.labels) add('descent', i, 'label', d.labelPosition);
            (d.path || []).forEach((p, j) => add('descent', i, 'path', p, j));
        });
    }
    if (show.alternatives) {
        (topo.alternatives || []).forEach((a, i) => (a.route || []).forEach((p, j) => add('alt', i, 'path', p, j)));
    }
    return list;
}

function hitHandle(p) {
    const r = 10 / scale();
    let best = null;
    let bestScore = Infinity;
    for (const h of handles()) {
        const d = Math.hypot(h.x - p.x, h.y - p.y);
        if (d > r) continue;
        const score = d - (sameItem(sel, h) ? r : 0); // the selected item's points win ties
        if (score < bestScore) { best = h; bestScore = score; }
    }
    return best;
}

function distToSegment(p, a, b) {
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const t = dx || dy ? clamp(((p.x - a[0]) * dx + (p.y - a[1]) * dy) / (dx * dx + dy * dy), 0, 1) : 0;
    return Math.hypot(p.x - (a[0] + t * dx), p.y - (a[1] + t * dy));
}

// The nearest path segment under p, as where a new point would go
function hitSegment(p) {
    const show = layers();
    const paths = [];
    if (show.route) paths.push({ kind: 'route', index: 0 });
    if (show.descent) topo.decent.forEach((d, i) => paths.push({ kind: 'descent', index: i }));
    if (show.alternatives) (topo.alternatives || []).forEach((a, i) => paths.push({ kind: 'alt', index: i }));
    const r = 8 / scale();
    let best = null;
    let bestScore = Infinity;
    for (const item of paths) {
        const path = itemOf(item.kind, item.index)[pathKey(item.kind)] || [];
        for (let i = 0; i < path.length - 1; i++) {
            const d = distToSegment(p, path[i], path[i + 1]);
            if (d > r) continue;
            const score = d - (sameItem(sel, item) ? r : 0);
            if (score < bestScore) { best = { ...item, part: 'path', point: i + 1 }; bestScore = score; }
        }
    }
    return best;
}

/** CHANGES & UNDO **/
function snapshot() {
    return JSON.stringify({ topo, sel });
}

function pushUndo() {
    undoStack.push(snapshot());
    if (undoStack.length > 200) undoStack.shift();
    redoStack = [];
    typingIn = null;
}

function commit(fn) {
    pushUndo();
    fn();
    changed();
}

// One undo step for a run of edits to the same field
function typed(field, fn) {
    if (typingIn !== field) {
        pushUndo();
        typingIn = field;
    }
    fn();
    changed({ sidebar: false });
}

function restore(from, to) {
    if (!from.length) return;
    to.push(snapshot());
    const before = topo;
    ({ topo, sel } = JSON.parse(from.pop()));
    typingIn = null;
    behindFrom = null;
    if (before.image !== topo.image || before.flag !== topo.flag) reloadImages();
    changed();
}
const undo = () => restore(undoStack, redoStack);
const redo = () => restore(redoStack, undoStack);

function changed({ sidebar = true, save = true } = {}) {
    requestDraw();
    if (sidebar) renderSidebar();
    renderJson();
    $('undo').disabled = !undoStack.length;
    $('redo').disabled = !redoStack.length;
    if (save) {
        try {
            localStorage.setItem(DRAFT_KEY, JSON.stringify({ topo, climbId: climbFile?.climbData?.id ?? null }));
        } catch (e) {
            // storage full or blocked: the draft is a convenience
        }
        $('restoreDraft').hidden = true;
    }
}

function select(s) {
    sel = s;
    typingIn = null;
    requestDraw();
    renderItems();
}

function setTool(t) {
    tool = t;
    editor.dataset.tool = t;
    document.querySelector(`input[name="tool"][value="${t}"]`).checked = true;
    if (t !== 'crop') crop = null;
    renderCrop();
    requestDraw();
}

/** CROP **/
function cropRect() {
    if (!crop) return null;
    const x = Math.min(crop.x0, crop.x1);
    const y = Math.min(crop.y0, crop.y1);
    const w = Math.abs(crop.x1 - crop.x0);
    const h = Math.abs(crop.y1 - crop.y0);
    return w >= 2 && h >= 2 ? { x, y, w, h } : null;
}

function renderCrop() {
    const r = cropRect();
    $('cropBar').hidden = tool !== 'crop' || !r;
    $('cropSize').textContent = r ? `${r.w} × ${r.h}` : '';
}

// Saves the cropped photo under topo.image's file name and moves every point to match.
// The photo can't be put back by undo, so the undo history is cleared.
async function applyCrop() {
    const r = cropRect();
    if (!r || !images || !images.img.width) return;
    const cut = document.createElement('canvas');
    cut.width = r.w;
    cut.height = r.h;
    cut.getContext('2d').drawImage(images.img, r.x, r.y, r.w, r.h, 0, 0, r.w, r.h);
    const name = (topo.image || '').split('/').pop() || 'crag.jpg';
    const png = /\.png$/i.test(name);
    const blob = await new Promise((resolve) => cut.toBlob(resolve, png ? 'image/png' : 'image/jpeg', 0.92));
    saveBlob(blob, name);
    forgetLocalImage();
    localImage = URL.createObjectURL(blob);

    const move = (p) => (isPoint(p) ? [p[0] - r.x, p[1] - r.y] : p);
    const movePath = (path) => (Array.isArray(path) ? path.map(move) : path);
    topo.route = movePath(topo.route);
    for (const p of topo.pitches) {
        p.belayPosition = move(p.belayPosition);
        p.labelPosition = move(p.labelPosition);
    }
    for (const d of topo.decent) {
        d.anchor = move(d.anchor);
        d.labelPosition = move(d.labelPosition);
        d.path = movePath(d.path);
    }
    for (const a of topo.alternatives || []) a.route = movePath(a.route);

    sel = null;
    behindFrom = null;
    undoStack = [];
    redoStack = [];
    typingIn = null;
    images = null;
    setTool('select');
    await reloadImages();
    changed();
}

/** EDIT ACTIONS **/
function nextEmptyPart(s) {
    const order = PART_ORDER[s.kind] || [];
    for (const part of order.slice(order.indexOf(s.part) + 1)) {
        if (!partFilled(s.kind, s.index, part)) return { ...s, part, point: null };
    }
    return null;
}

function addPoint(p) {
    const s = sel || { kind: 'route', index: 0, part: 'path', point: null };
    const xy = [p.x, p.y];
    commit(() => {
        if (s.part === 'path') {
            const path = pathOf(s);
            const at = Number.isInteger(s.point) ? s.point + 1 : path.length;
            path.splice(at, 0, xy);
            shiftBehind(s, at, 1);
            sel = { ...s, point: at };
        } else {
            setPoint(s, xy);
            sel = nextEmptyPart(s) || s;
        }
    });
}

function deleteSelected() {
    if (!sel) return;
    if (sel.part === 'path') {
        if (!Number.isInteger(sel.point)) return;
        commit(() => {
            const path = pathOf(sel);
            path.splice(sel.point, 1);
            shiftBehind(sel, sel.point, -1);
            sel = { ...sel, point: path.length ? Math.max(0, sel.point - 1) : null };
        });
    } else if (partFilled(sel.kind, sel.index, sel.part)) {
        commit(() => setPoint(sel, null));
    }
}

function nudge(dx, dy) {
    if (!sel || !isPoint(getPoint(sel))) return false;
    const [x, y] = getPoint(sel);
    typed('nudge', () => setPoint(sel, [x + dx, y + dy]));
    return true;
}

function listOf(kind) {
    if (kind === 'pitch') return topo.pitches;
    if (kind === 'descent') return topo.decent;
    if (!Array.isArray(topo.alternatives)) topo.alternatives = [];
    return topo.alternatives;
}

function addItem(kind) {
    const blank = {
        pitch: () => ({ belayPosition: null, labelPosition: null, grade: '', height: '' }),
        descent: () => ({ anchor: null, labelPosition: null, path: [], label: '' }),
        alt: () => ({ routeName: '', reference: '', grade: '', length: '', description: '', route: [] }),
    }[kind];
    commit(() => {
        const list = listOf(kind);
        list.push(blank());
        sel = { kind, index: list.length - 1, part: kind === 'alt' ? 'path' : PART_ORDER[kind][0], point: null };
    });
    setTool('add');
}

function removeItem(kind, index) {
    commit(() => {
        listOf(kind).splice(index, 1);
        if (sel && sel.kind === kind) {
            if (sel.index === index) sel = null;
            else if (sel.index > index) sel = { ...sel, index: sel.index - 1 };
        }
    });
}

function moveItem(kind, index, by) {
    const list = listOf(kind);
    const to = index + by;
    if (to < 0 || to >= list.length) return;
    commit(() => {
        [list[index], list[to]] = [list[to], list[index]];
        if (sel && sel.kind === kind) {
            if (sel.index === index) sel = { ...sel, index: to };
            else if (sel.index === to) sel = { ...sel, index };
        }
    });
}

/** DRAWING **/
let drawQueued = false;
function requestDraw() {
    if (drawQueued) return;
    drawQueued = true;
    requestAnimationFrame(() => {
        drawQueued = false;
        drawNow();
    });
}

function drawNow() {
    if (!topo || !images || !images.img.width) {
        canvas.width = overlay.width = 0;
        return;
    }
    const s = scale();
    const w = images.img.width * s;
    const h = images.img.height * s;
    const density = Math.min(window.devicePixelRatio || 1, MAX_CANVAS / Math.max(w, h));
    drawTopo(canvas, topo, images, { scale: s, density, layers: layers() });
    drawOverlay(s, density, w, h);
}

function drawOverlay(s, density, w, h) {
    overlay.width = w * density;
    overlay.height = h * density;
    overlay.style.width = w + 'px';
    overlay.style.height = h + 'px';
    const ctx = overlay.getContext('2d');
    ctx.scale(density, density);

    // the selected path's points joined in order, so a stray one stands out
    if (sel && sel.part === 'path') {
        const path = pathOf(sel);
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        path.forEach(([x, y], i) => (i ? ctx.lineTo(x * s, y * s) : ctx.moveTo(x * s, y * s)));
        ctx.stroke();
        ctx.setLineDash([]);
    }

    const r = cropRect();
    if (r) {
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.rect(r.x * s, r.y * s, r.w * s, r.h * s);
        ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
        ctx.fill('evenodd');
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1;
        ctx.strokeRect(r.x * s, r.y * s, r.w * s, r.h * s);
    }

    for (const hd of handles()) {
        const x = hd.x * s;
        const y = hd.y * s;
        ctx.beginPath();
        if (sameItem(sel, hd)) {
            const current = sel.part === hd.part && (hd.part !== 'path' || sel.point === hd.point);
            const r = current ? 7 : 5;
            ctx.rect(x - r, y - r, r * 2, r * 2);
            ctx.fillStyle = current ? '#cc191d' : '#fff';
            ctx.strokeStyle = current ? '#fff' : '#1C2331';
            ctx.lineWidth = 2;
        } else {
            ctx.arc(x, y, 3, 0, 2 * Math.PI);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.8)';
            ctx.strokeStyle = 'rgba(0, 0, 0, 0.6)';
            ctx.lineWidth = 1;
        }
        ctx.fill();
        ctx.stroke();
    }
}

/** ZOOM & PAN **/
function showZoom() {
    $('zoomLevel').textContent = Math.round(scale() * 100) + '%';
}

function fit() {
    if (!images || !images.img.width) return;
    zoom = 1;
    baseScale = fitScale(images.img, viewport.clientWidth, viewport.clientHeight);
    drawNow();
    viewport.scrollTo(0, 0);
    showZoom();
}

// Keeps the photo point under (clientX, clientY), or the middle of the view, where it was
function setZoom(z, at) {
    if (!images || !images.img.width) return;
    const vr = viewport.getBoundingClientRect();
    const ax = at ? at.clientX - vr.left : viewport.clientWidth / 2;
    const ay = at ? at.clientY - vr.top : viewport.clientHeight / 2;
    const sr = stage.getBoundingClientRect();
    const px = (vr.left + ax - sr.left) / scale();
    const py = (vr.top + ay - sr.top) / scale();
    zoom = clamp(z, 0.25, 12 / baseScale);
    drawNow();
    viewport.scrollLeft = stage.offsetLeft + px * scale() - ax;
    viewport.scrollTop = stage.offsetTop + py * scale() - ay;
    showZoom();
}

function toPhoto(e) {
    const r = overlay.getBoundingClientRect();
    return {
        x: clamp(Math.round((e.clientX - r.left) * images.img.width / r.width), 0, images.img.width),
        y: clamp(Math.round((e.clientY - r.top) * images.img.height / r.height), 0, images.img.height),
    };
}

function pinchState() {
    const [a, b] = [...pointers.values()];
    return {
        dist: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
        clientX: (a.clientX + b.clientX) / 2,
        clientY: (a.clientY + b.clientY) / 2,
    };
}

overlay.addEventListener('pointerdown', (e) => {
    if (!topo || !images) return;
    try {
        overlay.setPointerCapture(e.pointerId);
    } catch (err) {
        // not an active pointer (synthetic events)
    }
    pointers.set(e.pointerId, e);
    if (pointers.size === 2) {
        drag = null;
        pinch = { ...pinchState(), zoom };
        return;
    }
    if (e.button === 1 || spaceDown) {
        e.preventDefault();
        pan = { x: e.clientX, y: e.clientY, left: viewport.scrollLeft, top: viewport.scrollTop };
        editor.classList.add('panning');
        return;
    }
    if (e.button !== 0) return;
    const p = toPhoto(e);
    if (tool === 'crop') {
        crop = { x0: p.x, y0: p.y, x1: p.x, y1: p.y };
        cropDrag = true;
        renderCrop();
        requestDraw();
        return;
    }
    const hit = hitHandle(p);
    if (behindFrom) {
        const from = behindFrom;
        behindFrom = null;
        if (hit && hit.part === 'path' && sameItem(from, hit) && hit.point !== from.point) {
            commit(() => {
                tidyBehind(from, [...behindOf(from), [from.point, hit.point]]);
                sel = { kind: hit.kind, index: hit.index, part: 'path', point: hit.point };
            });
            return;
        }
        renderItems();
    }
    if (hit) {
        select({ kind: hit.kind, index: hit.index, part: hit.part, point: hit.point });
        drag = { x: e.clientX, y: e.clientY, pushed: false };
        return;
    }
    if (tool === 'add') {
        addPoint(p);
        return;
    }
    const seg = hitSegment(p);
    if (seg) {
        commit(() => {
            pathOf(seg).splice(seg.point, 0, [p.x, p.y]);
            shiftBehind(seg, seg.point, 1);
            sel = seg;
        });
        drag = { x: e.clientX, y: e.clientY, pushed: true };
        return;
    }
    select(null);
});

overlay.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, e);
    if (pinch && pointers.size === 2) {
        const now = pinchState();
        viewport.scrollLeft -= now.clientX - pinch.clientX;
        viewport.scrollTop -= now.clientY - pinch.clientY;
        setZoom(pinch.zoom * now.dist / pinch.dist, now);
        pinch = { ...pinch, clientX: now.clientX, clientY: now.clientY };
        return;
    }
    if (pan) {
        viewport.scrollLeft = pan.left - (e.clientX - pan.x);
        viewport.scrollTop = pan.top - (e.clientY - pan.y);
        return;
    }
    if (cropDrag) {
        const p = toPhoto(e);
        crop.x1 = p.x;
        crop.y1 = p.y;
        renderCrop();
        requestDraw();
        return;
    }
    if (drag && sel) {
        if (!drag.pushed) {
            if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return; // a click, not a drag
            pushUndo();
            drag.pushed = true;
        }
        const p = toPhoto(e);
        setPoint(sel, [p.x, p.y]);
        requestDraw();
    }
});

function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (drag?.pushed) changed();
    drag = null;
    cropDrag = false;
    pan = null;
    editor.classList.remove('panning');
}
overlay.addEventListener('pointerup', endPointer);
overlay.addEventListener('pointercancel', endPointer);

viewport.addEventListener('wheel', (e) => {
    if (!e.ctrlKey && !e.metaKey) return; // plain wheel scrolls; ctrl+wheel and trackpad pinch zoom
    e.preventDefault();
    setZoom(zoom * Math.exp(-e.deltaY * 0.002), e);
}, { passive: false });

window.addEventListener('resize', () => {
    if (!images || !images.img.width) return;
    baseScale = fitScale(images.img, viewport.clientWidth, viewport.clientHeight);
    drawNow();
    showZoom();
});

document.addEventListener('keydown', (e) => {
    const inField = e.target.closest('input:not([type="radio"]):not([type="checkbox"]), textarea, select');
    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    if (inField) return; // the field's own undo and arrows
    if (mod && key === 'z') { e.preventDefault(); e.shiftKey ? redo() : undo(); return; }
    if (mod && key === 'y') { e.preventDefault(); redo(); return; }
    if (mod) return;
    const step = e.shiftKey ? 10 : 1;
    switch (e.key) {
        case 'Delete':
        case 'Backspace':
            e.preventDefault();
            deleteSelected();
            break;
        case 'Escape':
            behindFrom = null;
            crop = null;
            renderCrop();
            select(null);
            break;
        case ' ':
            if (e.target.closest('button')) return;
            e.preventDefault();
            spaceDown = true;
            break;
        case 'ArrowLeft': if (nudge(-step, 0)) e.preventDefault(); break;
        case 'ArrowRight': if (nudge(step, 0)) e.preventDefault(); break;
        case 'ArrowUp': if (nudge(0, -step)) e.preventDefault(); break;
        case 'ArrowDown': if (nudge(0, step)) e.preventDefault(); break;
    }
});
document.addEventListener('keyup', (e) => {
    if (e.key === ' ') spaceDown = false;
});

/** SIDEBAR **/
function renderSidebar() {
    renderTopoFields();
    renderItems();
}

function renderTopoFields() {
    for (const input of document.querySelectorAll('[data-topo]')) {
        input.disabled = !topo;
        if (topo && input !== document.activeElement) input.value = topo[input.dataset.topo] ?? input.dataset.default ?? '';
    }
    $('newTopo').disabled = !topo;
    $('downloadJson').disabled = $('copyJson').disabled = $('downloadImages').disabled = !topo;
}

function partButton(kind, index, part, text) {
    const filled = partFilled(kind, index, part);
    const active = sameItem(sel, { kind, index }) && sel.part === part;
    return el('button', {
        type: 'button',
        class: 'part' + (filled ? '' : ' empty') + (active ? ' active' : ''),
        'aria-pressed': String(active),
        onclick: () => {
            select({ kind, index, part, point: null });
            if (!filled) setTool('add');
        },
    }, part === 'path' ? `${text} (${filled})` : text);
}

// Behind starts a faded stretch at the selected point; each stretch has its own remove button
function behindRow(kind, index) {
    const s = { kind, index };
    const pointPicked = sameItem(sel, s) && sel.part === 'path' && Number.isInteger(sel.point);
    const waiting = Boolean(sameItem(behindFrom, s));
    return el('div', { class: 'bar' },
        el('button', {
            type: 'button',
            class: 'part' + (waiting ? ' active' : ''),
            'aria-pressed': String(waiting),
            disabled: !pointPicked && !waiting,
            onclick: () => {
                behindFrom = waiting ? null : { ...sel };
                renderItems();
            },
        }, 'Behind'),
        ...behindOf(s).map(([a, b], i) => el('button', {
            type: 'button',
            class: 'danger',
            'aria-label': `Remove behind ${a}–${b}`,
            onclick: () => commit(() => setBehind(s, behindOf(s).filter((_, k) => k !== i))),
        }, `${a}–${b} ✕`)));
}

function field(text, obj, key, id, multiline = false) {
    const input = el(multiline ? 'textarea' : 'input', {
        type: multiline ? null : 'text',
        rows: multiline ? 3 : null,
        value: obj[key] ?? '',
        oninput: () => typed(id, () => { obj[key] = input.value; }),
    });
    return el('label', {}, text, input);
}

function itemBox(kind, index, title, ...rows) {
    const list = listOf(kind);
    return el('div', { class: 'item' + (sameItem(sel, { kind, index }) ? ' selected' : '') },
        el('div', { class: 'bar' },
            el('h3', {}, title),
            el('span', { class: 'spacer' }),
            el('button', { type: 'button', 'aria-label': 'Move up', disabled: index === 0, onclick: () => moveItem(kind, index, -1) }, '↑'),
            el('button', { type: 'button', 'aria-label': 'Move down', disabled: index === list.length - 1, onclick: () => moveItem(kind, index, 1) }, '↓'),
            el('button', { type: 'button', class: 'danger', onclick: () => removeItem(kind, index) }, 'Delete')),
        ...rows);
}

function renderItems() {
    const box = $('items');
    if (!topo) {
        box.replaceChildren();
        return;
    }
    box.replaceChildren(
        el('h2', {}, 'Route'),
        el('div', { class: 'item' + (sameItem(sel, { kind: 'route', index: 0 }) ? ' selected' : '') },
            el('div', { class: 'bar' },
                partButton('route', 0, 'path', 'Line'),
                el('span', { class: 'spacer' }),
                el('button', { type: 'button', class: 'danger', disabled: !topo.route.length, onclick: () => commit(() => { topo.route = []; delete topo.routeBehind; }) }, 'Clear')),
            behindRow('route', 0)),

        el('h2', {}, 'Pitches'),
        ...topo.pitches.map((p, i) => itemBox('pitch', i, `Pitch ${i + 1}`,
            el('div', { class: 'bar' }, partButton('pitch', i, 'belay', 'Belay'), partButton('pitch', i, 'label', 'Label')),
            el('div', { class: 'grid' }, field('Grade', p, 'grade', `pitch${i}grade`), field('Height', p, 'height', `pitch${i}height`)))),
        el('button', { type: 'button', onclick: () => addItem('pitch') }, '+ Pitch'),

        el('h2', {}, 'Descent'),
        ...topo.decent.map((d, i) => itemBox('descent', i, `Descent ${i + 1}`,
            el('div', { class: 'bar' }, partButton('descent', i, 'anchor', 'Anchor'), partButton('descent', i, 'label', 'Label'), partButton('descent', i, 'path', 'Path')),
            behindRow('descent', i),
            field('Label text', d, 'label', `descent${i}label`))),
        el('button', { type: 'button', onclick: () => addItem('descent') }, '+ Descent'),

        el('h2', {}, 'Alternatives'),
        ...(topo.alternatives || []).map((a, i) => itemBox('alt', i, `Alternative ${i + 1}`,
            el('div', { class: 'bar' }, partButton('alt', i, 'path', 'Line')),
            behindRow('alt', i),
            el('div', { class: 'grid' },
                field('Reference', a, 'reference', `alt${i}ref`),
                field('Route name', a, 'routeName', `alt${i}name`),
                field('Grade', a, 'grade', `alt${i}grade`),
                field('Length', a, 'length', `alt${i}length`)),
            field('Description', a, 'description', `alt${i}desc`, true))),
        el('button', { type: 'button', onclick: () => addItem('alt') }, '+ Alternative'),
    );
    box.querySelectorAll('h2').forEach((h, i) => { if (i) h.style.marginTop = '1rem'; });
    box.querySelector('.item.selected')?.scrollIntoView({ block: 'nearest' });
}

for (const input of document.querySelectorAll('[data-topo]')) {
    const key = input.dataset.topo;
    input.addEventListener('input', () => typed(key, () => {
        if (input.type === 'number') {
            const n = parseInt(input.value, 10);
            if (Number.isFinite(n) && n > 0) topo[key] = n;
        } else {
            topo[key] = input.value;
        }
    }));
    if (key === 'flag' || key === 'image') input.addEventListener('change', reloadImages);
}
document.addEventListener('focusout', () => { typingIn = null; });

for (const box of document.querySelectorAll('[data-layer]')) {
    box.addEventListener('change', requestDraw);
}
for (const radio of document.querySelectorAll('input[name="tool"]')) {
    radio.addEventListener('change', () => setTool(radio.value));
}
$('applyCrop').addEventListener('click', applyCrop);
$('cancelCrop').addEventListener('click', () => setTool('select'));
$('undo').addEventListener('click', undo);
$('redo').addEventListener('click', redo);
$('zoomIn').addEventListener('click', () => setZoom(zoom * 1.5));
$('zoomOut').addEventListener('click', () => setZoom(zoom / 1.5));
$('zoomFit').addEventListener('click', fit);

/** JSON **/
// 4-space JSON with each [x, y] kept on one line
function pretty(value) {
    return JSON.stringify(value, null, 4).replace(/\[\s+(-?[\d.]+),\s+(-?[\d.]+)\s+\]/g, '[$1, $2]');
}

function setBase(file) {
    $('majorChange').checked = false;
    majorStamp = null;
    imagesMade = false;
    const t = normalise(file.topoData || {});
    base = { topo: JSON.stringify(t), alts: (t.alternatives || []).length, lastUpdate: file.climbData.lastUpdate };
}

// The whole climb file when a climb is open: lastUpdate a second on for a change, now for a major one
// The pre-drawn topos the card shows before the canvas (README: images 2 to 5), widths as there
const STATIC_SIZES = [['', 4000], ['-small', 1080], ['-medium', 1600], ['-large', 2160]];

// How many of the README's topo images the photo is wide enough for: 2 to 5
function dataFileFor(width) {
    return STATIC_SIZES.filter(([suffix, max]) => !suffix || width >= max).length + 1;
}

function output() {
    if (!climbFile) return topo;
    const climbData = { ...climbFile.climbData };
    // a climb without a drawn topo (0 or none) may lack the images, so only once they're made
    if (images && images.img.width && (climbData.topo?.dataFile >= 2 || imagesMade)) {
        climbData.topo = { ...climbData.topo, dataFile: dataFileFor(images.img.width) };
    }
    const dataFileChanged = climbData.topo?.dataFile !== climbFile.climbData.topo?.dataFile;
    const major = $('majorChange').checked || (topo.alternatives || []).length > base.alts;
    const then = Date.parse(base.lastUpdate);
    const fresh = major || !Number.isFinite(then);
    if (!fresh) majorStamp = null;
    if (fresh) {
        majorStamp ??= new Date().toISOString();
        climbData.lastUpdate = majorStamp;
    } else if (dataFileChanged || JSON.stringify(topo) !== base.topo) {
        climbData.lastUpdate = new Date(then + 1000).toISOString();
    } else {
        climbData.lastUpdate = base.lastUpdate;
    }
    return { ...climbFile, climbData, topoData: topo };
}

// data.json needs the climb's new stamp, and a top-level one newer than it had
function renderStamps(file) {
    const stamp = file?.climbData?.lastUpdate;
    const show = Boolean(climbFile && stamp && stamp !== base.lastUpdate);
    $('stamps').hidden = !show;
    if (!show) return;
    const top = Date.parse(dataJsonLastUpdate);
    $('stampClimbName').textContent = 'Climb ' + file.climbData.id;
    $('stampClimb').textContent = stamp;
    $('stampTop').textContent = Number.isFinite(top) && top >= Date.parse(stamp) ? new Date(top + 1000).toISOString() : stamp;
}

function renderJson() {
    const file = topo ? output() : null;
    if (document.activeElement !== jsonBox) jsonBox.value = file ? pretty(file) : '';
    renderStamps(file);
    $('majorChangeField').hidden = !climbFile;
    $('jsonError').hidden = true;
    const id = climbFile?.climbData?.id;
    $('jsonId').textContent = id == null ? '' : id + '.json';
    $('jsonId').hidden = id == null;
}

function showJsonError(text) {
    $('jsonError').textContent = text;
    $('jsonError').hidden = false;
}

async function copyText(button, text) {
    try {
        await navigator.clipboard.writeText(text);
        button.textContent = 'Copied';
    } catch (err) {
        button.textContent = 'Copy failed';
    }
    setTimeout(() => { button.textContent = 'Copy'; }, 1500);
}

$('copyJson').addEventListener('click', (e) => {
    renderJson();
    copyText(e.currentTarget, jsonBox.value);
});
for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', () => {
        renderJson();
        copyText(button, $(button.dataset.copy).textContent);
    });
}

function saveBlob(blob, name) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

$('downloadJson').addEventListener('click', () => {
    renderJson();
    saveBlob(new Blob([jsonBox.value], { type: 'application/json' }), climbFile ? `${climbFile.climbData.id}.json` : 'topoData.json');
});

function staticTopoName() {
    const url = climbFile?.climbData?.topo?.url;
    if (url) return url.split('/').pop().replace(/\.jpe?g$/i, '');
    return (topo.image || 'topo').split('/').pop().replace(/\.[^.]+$/, '') + '-topo';
}

$('downloadImages').addEventListener('click', async (e) => {
    const button = e.currentTarget;
    if (!images || !images.img.width) return;
    const name = staticTopoName();
    const width = images.img.width;
    button.disabled = true;
    try {
        for (const [suffix, max] of STATIC_SIZES) {
            if (suffix && width < max) continue; // too small a photo for this size
            const target = document.createElement('canvas');
            drawTopo(target, topo, images, { scale: Math.min(1, max / width), density: 1, layers: layers() });
            const blob = await new Promise((resolve) => target.toBlob(resolve, 'image/jpeg', 0.85));
            saveBlob(blob, name + suffix + '.jpg');
            await new Promise((resolve) => setTimeout(resolve, 300)); // browsers drop downloads fired together
        }
        imagesMade = true;
    } finally {
        button.disabled = false;
        renderJson();
    }
});

$('majorChange').addEventListener('change', renderJson);

$('applyJson').addEventListener('click', async () => {
    let parsed;
    try {
        parsed = JSON.parse(jsonBox.value);
    } catch (err) {
        showJsonError(err.message);
        return;
    }
    const next = parsed && parsed.topoData ? parsed.topoData : parsed;
    if (!next || typeof next !== 'object' || Array.isArray(next)) {
        showJsonError('Not topo JSON');
        return;
    }
    if (parsed.climbData) {
        // the same climb keeps its lastUpdate as opened, not a stamp already bumped
        if (!climbFile || climbFile.climbData.id !== parsed.climbData.id) setBase(parsed);
        climbFile = parsed;
    }
    jsonBox.blur();
    if (!topo) {
        await setTopo(next);
        return;
    }
    const before = topo;
    commit(() => {
        topo = normalise(next);
        sel = null;
    });
    if (before.image !== topo.image || before.flag !== topo.flag) reloadImages();
});

/** LOADING **/
function showStatus(text) {
    $('status').textContent = text;
    $('status').hidden = !text;
}

async function reloadImages() {
    if (!topo) return;
    const ticket = ++imageLoad;
    const loaded = await loadTopoImages(topo, localImage);
    if (ticket !== imageLoad) return; // a later load superseded this one
    const first = !images || !images.img.width;
    images = loaded;
    showStatus(images.img.width ? '' : 'Image not found');
    if (first) fit();
    else requestDraw();
}

async function setTopo(t) {
    topo = normalise(t);
    sel = null;
    behindFrom = null;
    undoStack = [];
    redoStack = [];
    typingIn = null;
    images = null;
    await reloadImages();
    fit();
    changed({ save: false });
}

function forgetLocalImage() {
    if (localImage) URL.revokeObjectURL(localImage);
    localImage = null;
}

async function openClimb(id) {
    showStatus('Loading…');
    try {
        const res = await fetch(`/data/climbs/${id}.json`, { cache: 'no-cache' });
        if (!res.ok) throw new Error(res.status);
        const file = await res.json();
        climbFile = file;
        setBase(file);
        forgetLocalImage();
        const c = file.climbData;
        const flag = FLAGS[(c.country || '').toLowerCase().replace(/\s/g, '')];
        await setTopo(file.topoData || blankTopo(c.topo?.url ? '/' + c.topo.url : '', flag ? `/img/flags/${flag}.png` : ''));
        $('climbList').value = String(id);
    } catch (err) {
        showStatus(`Climb ${id} failed to load`);
    }
}

async function useImageFile(file) {
    forgetLocalImage();
    localImage = URL.createObjectURL(file);
    if (topo) {
        images = null;
        await reloadImages();
    } else {
        climbFile = null;
        await setTopo(blankTopo(`/img/topos/${file.name}`));
    }
}

async function loadClimbList() {
    try {
        const res = await fetch('/data/data.json', { cache: 'no-cache' });
        const data = await res.json();
        dataJsonLastUpdate = data.lastUpdate;
        const climbs = data.climbs.slice().sort((a, b) => a.cliff.localeCompare(b.cliff) || a.routeName.localeCompare(b.routeName));
        for (const c of climbs) {
            $('climbList').append(el('option', { value: c.id }, `${c.cliff} – ${c.routeName}${c.status === 'publish' ? '' : ` (${c.status})`}`));
        }
        renderJson();
    } catch (err) {
        showStatus('Climb list failed to load');
    }
}

$('climbList').addEventListener('change', (e) => {
    if (e.target.value) openClimb(e.target.value);
});
$('imageFile').addEventListener('change', (e) => {
    if (e.target.files[0]) useImageFile(e.target.files[0]);
    e.target.value = '';
});
viewport.addEventListener('dragover', (e) => e.preventDefault());
viewport.addEventListener('drop', (e) => {
    e.preventDefault();
    const file = [...e.dataTransfer.files].find((f) => f.type.startsWith('image/'));
    if (file) useImageFile(file);
});
$('newTopo').addEventListener('click', () => {
    climbFile = null;
    $('climbList').value = '';
    commit(() => {
        topo = blankTopo(topo.image, topo.flag);
        sel = null;
    });
});
$('restoreDraft').addEventListener('click', async () => {
    const draft = JSON.parse(localStorage.getItem(DRAFT_KEY));
    climbFile = null;
    if (draft.climbId != null) {
        try {
            climbFile = await (await fetch(`/data/climbs/${draft.climbId}.json`, { cache: 'no-cache' })).json();
            setBase(climbFile);
            $('climbList').value = String(draft.climbId);
        } catch (err) {
            climbFile = null;
        }
    }
    forgetLocalImage();
    await setTopo(draft.topo);
    $('restoreDraft').hidden = true;
});

for (const code of Object.values(FLAGS)) $('flagList').append(el('option', { value: `/img/flags/${code}.png` }));
$('restoreDraft').hidden = !localStorage.getItem(DRAFT_KEY);
setTool('select');
renderSidebar();
loadClimbList();
const startId = new URLSearchParams(location.search).get('id');
if (startId) openClimb(startId);

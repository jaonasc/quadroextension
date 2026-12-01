/* Experimental, entirely local exemplar repair. No models or network calls.
 * OCR rectangles constrain ink detection; they are never filled as rectangles.
 * Repeated textures and smooth shading can be copied from nearby intact pixels.
 * This cannot infer missing illustration detail: ambiguous/border-connected ink
 * and regions outside the processing budget deliberately remain unchanged.
 */
(function(root) {
    'use strict';
    const median = values => {
        values.sort((a, b) => a - b);
        return values.length ? values[Math.floor(values.length / 2)] : 255;
    };
    function repair(image, boxes, options) {
        options = options || {};
        const { width: w, height: h } = image;
        // Guard before accessing image.data or allocating any pixel buffers.
        // Skipped results expose the original data lazily if a caller asks for
        // it; rendering only needs repairedPixels and avoids even that access.
        if (!Number.isInteger(w) || !Number.isInteger(h) || w <= 0 || h <= 0 || w * h > 20000000) {
            return { get data() { return image.data; }, mask: null, width: w, height: h, repairedPixels: 0, skipped: true };
        }
        const source = image.data;
        const data = new Uint8ClampedArray(source);
        const mask = new Uint8Array(w * h);
        const result = { data, mask, width: w, height: h, repairedPixels: 0 };
        const maxArea = options.maxArea === undefined ? 1000000 : options.maxArea;
        const maxPixels = options.maxPixels === undefined ? 30000 : options.maxPixels;
        let area = 0, selected = 0;
        const components = [];
        const lum = p => (source[p * 4] + source[p * 4 + 1] + source[p * 4 + 2]) / 3;
        for (const box of boxes || []) {
            if (!box.target) continue;
            for (const line of (box.sourceOCR && box.sourceOCR.lines) || []) {
                const g = line.geometry || {};
                const x = Number(g.X ?? g.x), y = Number(g.Y ?? g.y);
                const lw = Number(g.width ?? g.Width), lh = Number(g.height ?? g.Height);
                if (![x, y, lw, lh].every(Number.isFinite) || lw <= 0 || lh <= 0) continue;
                const pad = 3;
                const left = Math.max(0, Math.floor(x - pad)), top = Math.max(0, Math.floor(y - pad));
                const right = Math.min(w, Math.ceil(x + lw + pad)), bottom = Math.min(h, Math.ceil(y + lh + pad));
                const rw = right - left, rh = bottom - top;
                if (rw <= 0 || rh <= 0 || area + rw * rh > maxArea) continue;
                area += rw * rh;
                const ring = [];
                for (let yy = top; yy < bottom; yy++) for (let xx = left; xx < right; xx++) {
                    if (xx < x || xx >= x + lw || yy < y || yy >= y + lh) ring.push(lum(yy * w + xx));
                }
                const background = median(ring);
                // Robust noise estimate tolerates ordinary retícula variation.
                const noise = median(ring.map(v => Math.abs(v - background)));
                const threshold = Math.max(28, noise * 3.5);
                const candidates = new Uint8Array(rw * rh);
                for (let yy = top; yy < bottom; yy++) for (let xx = left; xx < right; xx++) {
                    const delta = lum(yy * w + xx) - background;
                    if (background >= 128 ? delta < -threshold : delta > threshold) candidates[(yy - top) * rw + xx - left] = 1;
                }
                for (let seed = 0; seed < candidates.length; seed++) {
                    if (!candidates[seed]) continue;
                    const queue = [seed], pixels = [];
                    candidates[seed] = 0;
                    let touchesEdge = false;
                    for (let head = 0; head < queue.length; head++) {
                        const p = queue[head], cx = p % rw, cy = Math.floor(p / rw);
                        pixels.push((cy + top) * w + cx + left);
                        if (cx === 0 || cy === 0 || cx === rw - 1 || cy === rh - 1) touchesEdge = true;
                        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
                            const nx = cx + dx, ny = cy + dy, n = ny * rw + nx;
                            if (nx >= 0 && nx < rw && ny >= 0 && ny < rh && candidates[n]) {
                                candidates[n] = 0; queue.push(n);
                            }
                        }
                    }
                    // A stroke continuing outside the OCR region is likely art
                    // or a balloon edge. Do not erase it to improve text removal.
                    if (touchesEdge || pixels.length < 2 || pixels.length > lw * lh * 0.6 || selected + pixels.length > maxPixels) continue;
                    selected += pixels.length;
                    components.push({ pixels, radius: Math.min(36, Math.max(12, Math.ceil(lh * 1.5))) });
                    for (const p of pixels) mask[p] = 1;
                }
            }
        }
        // Match a component's surrounding context against nearby intact patches.
        // A per-channel offset preserves smooth shading when borrowing texture.
        const plannedMask = mask.slice();
        mask.fill(0);
        let comparisons = 0;
        for (const component of components) {
            const pixels = component.pixels;
            const contextSet = new Set();
            for (const p of pixels) {
                const x = p % w, y = Math.floor(p / w);
                for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
                    const nx = x + dx, ny = y + dy, q = ny * w + nx;
                    if (nx >= 0 && nx < w && ny >= 0 && ny < h && !plannedMask[q]) contextSet.add(q);
                }
            }
            const allContext = Array.from(contextSet);
            const stride = Math.max(1, Math.ceil(allContext.length / 64));
            const context = allContext.filter((_, i) => i % stride === 0);
            if (context.length < 6 || comparisons > 2500000) continue;
            let best = null;
            const radius = component.radius;
            const step = Math.max(1, Math.ceil(radius / 12));
            const extent = Math.floor(radius / step) * step;
            for (let dy = -extent; dy <= extent; dy += step) for (let dx = -extent; dx <= extent; dx += step) {
                if (!dx && !dy) continue;
                const shift = dy * w + dx;
                const valid = p => {
                    const xx = p % w + dx, yy = Math.floor(p / w) + dy;
                    return xx >= 0 && xx < w && yy >= 0 && yy < h && !plannedMask[p + shift];
                };
                if (!pixels.every(valid) || !context.every(valid)) continue;
                const bias = [0, 0, 0];
                for (const p of context) for (let c = 0; c < 3; c++) bias[c] += source[p * 4 + c] - source[(p + shift) * 4 + c];
                for (let c = 0; c < 3; c++) bias[c] /= context.length;
                let error = 0;
                for (const p of context) for (let c = 0; c < 3; c++) {
                    const delta = source[p * 4 + c] - source[(p + shift) * 4 + c] - bias[c];
                    error += delta * delta;
                }
                comparisons += context.length;
                error = error / (context.length * 3) + (dx * dx + dy * dy) * 0.002;
                if (!best || error < best.error) best = { shift, bias, error };
            }
            // Poor context match means nearby art cannot support a safe copy.
            if (!best || best.error > 900) continue;
            for (const p of pixels) {
                for (let c = 0; c < 3; c++) data[p * 4 + c] = source[(p + best.shift) * 4 + c] + best.bias[c];
                mask[p] = 1; result.repairedPixels++;
            }
        }
        return result;
    }
    root.QuadroInpaint = { repair };
})(globalThis);

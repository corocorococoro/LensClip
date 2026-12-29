import type { Box } from '../shared';
import type { Focus } from './db';

export const clamp = (v: number) => Math.max(0, Math.min(1000, Math.round(v)));

// The same normalized region drives the preview, the outgoing JPEG and the
// inverse transform. At the edges the tap may be off-center within the crop.
export function selection({ x, y }: Focus): Box {
    return [clamp(y - 220), clamp(x - 220), clamp(y + 220), clamp(x + 220)];
}

export function localPoint(focus: Focus) {
    const [top, left, bottom, right] = selection(focus);
    return [
        clamp(((focus.x - left) * 1000) / (right - left)),
        clamp(((focus.y - top) * 1000) / (bottom - top)),
    ].join(',');
}

export function toPhotoBox([y1, x1, y2, x2]: Box, focus: Focus): Box {
    const [top, left, bottom, right] = selection(focus);
    const y = (n: number) => top + (n * (bottom - top)) / 1000;
    const x = (n: number) => left + (n * (right - left)) / 1000;
    return [y(y1), x(x1), y(y2), x(x2)];
}

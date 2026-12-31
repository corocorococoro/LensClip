import { z } from 'zod';

export const categories = {
    animal: 'どうぶつ',
    insect: 'むし',
    plant: 'しょくぶつ',
    food: 'たべもの',
    vehicle: 'のりもの',
    place: 'ばしょ',
    tool: 'どうぐ',
    other: 'そのほか',
} as const;
export const category = z.enum(Object.keys(categories) as [keyof typeof categories]);
export const tags = z.array(z.string().trim().min(1).max(30)).max(10);
// Gemini uses normalized [top, left, bottom, right], not pixel coordinates.
const coordinate = z.number().min(0).max(1000);
export const subjectBox = z
    .tuple([coordinate, coordinate, coordinate, coordinate])
    .refine(([top, left, bottom, right]) => top < bottom && left < right);
export type Box = z.infer<typeof subjectBox>;
export const consentVersion = 2;

// English names, including common hyphens, apostrophes and parenthetical variants.
export function speechName(input: string) {
    const name = input.normalize('NFC').trim().replace(/ +/g, ' ');
    return name.length <= 100 &&
        /\p{Script=Latin}/u.test(name) &&
        /^[\p{Script=Latin}0-9 .,'’()&-]+$/u.test(name)
        ? name
        : '';
}
export const card = z
    .object({
        // Earlier photos and user-supplied names have no AI estimate.
        confidence: z.number().min(0).max(1).optional(),
        lookFor: z.array(z.string().trim().min(1).max(150)).max(3).optional(),
        caution: z.string().trim().max(200).optional(),
        name: z.string().trim().min(1).max(80),
        category,
        english: z.string().max(100),
        description: z.string().trim().min(1).max(800),
        facts: z.array(z.string().max(250)).max(3),
        questions: z.array(z.string().max(250)).max(3),
        tags,
    })
    .strict();
export const analysis = card.extend({
    box_2d: subjectBox.optional(),
    alternatives: z.array(card).max(2).optional(),
});
export const locatedAnalysis = analysis.extend({ box_2d: subjectBox });
export const MAX_JPEG = 3 * 1024 * 1024;

// Accept only a bounded, single-scan JPEG produced by the canvas. Omit all
// application/comment segments (EXIF, XMP, ICC etc.) before storage or transfer.
export function cleanJpeg(bytes: Uint8Array, maxEdge = 1600): Uint8Array<ArrayBuffer> {
    const reject = (): never => {
        throw new Error('Invalid JPEG');
    };
    if (bytes.length > MAX_JPEG || bytes[0] !== 255 || bytes[1] !== 216) reject();
    const output = new Uint8Array(bytes.length);
    output.set(bytes.subarray(0, 2));
    let pos = 2,
        written = 2,
        frame = false,
        quant = false,
        huffman = false;
    const u16 = (at: number) => bytes[at] * 256 + bytes[at + 1];
    while (pos + 4 <= bytes.length) {
        if (bytes[pos] !== 255) reject();
        const marker = bytes[pos + 1],
            size = u16(pos + 2),
            end = pos + 2 + size;
        if (size < 2 || end > bytes.length) reject();
        if (marker === 0xfe || (marker >= 0xe0 && marker <= 0xef)) {
            pos = end;
            continue;
        }
        if (marker === 0xc0) {
            if (frame || size < 11 || bytes[pos + 4] !== 8) reject();
            const height = u16(pos + 5),
                width = u16(pos + 7);
            if (!height || !width || Math.max(width, height) > maxEdge) reject();
            frame = true;
        } else if (marker === 0xdb) quant = true;
        else if (marker === 0xc4) huffman = true;
        else if (marker === 0xda) {
            if (!frame || !quant || !huffman || size < 8) reject();
            for (let i = end; i < bytes.length; i++) {
                if (bytes[i] !== 255) continue;
                const next = bytes[++i];
                if (next === 0 || (next >= 0xd0 && next <= 0xd7)) continue;
                if (next !== 217 || i !== bytes.length - 1 || i <= end + 1) reject();
                output.set(bytes.subarray(pos), written);
                return output.slice(0, written + bytes.length - pos);
            }
            reject();
        } else if (marker !== 0xdd) reject();
        output.set(bytes.subarray(pos, end), written);
        written += end - pos;
        pos = end;
    }
    return reject();
}

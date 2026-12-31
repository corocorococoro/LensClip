import Dexie, { type Table } from 'dexie';
import { z } from 'zod';
import { analysis, category, tags, consentVersion } from '../shared';
import { prepare } from './images';

// The current answer stays at the top level for the library and quiz.
// Remember its position so picking a card never rearranges the candidate row.
const savedAnalysis = analysis.extend({ selectedIndex: z.number().int().min(0).max(2).optional() });
export const recordSchema = z.object({
    id: z.uuid(),
    created: z.number().int().nonnegative().max(8640000000000000),
    title: z.string().max(80),
    category: category.nullable(),
    tags,
    gps: z
        .object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180) })
        .nullable(),
    result: savedAnalysis.nullable(),
    // A corrected subject must not inherit the previous subject's facts.
    originalResult: savedAnalysis.optional(),
    blocked: z.literal(true).optional(),
    achievement: z
        .object({
            number: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
            first: category.nullable(),
        })
        .optional(),
});
export type RecordData = z.infer<typeof recordSchema>;
export type Phase =
    | 'saved'
    | 'pending'
    | 'processing'
    | 'completed'
    | 'retry_wait'
    | 'unknown'
    | 'failed'
    | 'unidentified'
    | 'blocked'
    | 'unavailable';
export type Photo = RecordData & {
    phase: Phase;
    attempts: number;
    due: number;
    attemptId?: string;
    // Pending selection is not part of the backup or of a finished result.
    focus?: Focus;
    correcting?: boolean;
};
export type Settings = {
    id: 'device';
    gps: boolean;
    consentVersion?: number;
    speechConsent?: boolean;
    progress?: { total: number; seen: Photo['category'][] };
};
export const defaults: Settings = { id: 'device', gps: false };
export { consentVersion };
export type Focus = { x: number; y: number };

class Collection extends Dexie {
    photos!: Table<Photo, string>;
    // ArrayBuffer also works in WebKit storage contexts that reject Blob values.
    images!: Table<{ id: string; bytes: ArrayBuffer }, string>;
    thumbs!: Table<{ id: string; bytes: ArrayBuffer }, string>;
    settings!: Table<Settings, string>;
    voices!: Table<{ key: string; created: number; bytes: ArrayBuffer }, string>;

    constructor() {
        super('LensClip');
        this.version(1).stores({
            photos: 'id,created,phase,[phase+due]',
            images: 'id',
            thumbs: 'id',
            settings: 'id',
        });
        // Earlier releases used an optional AI switch. Neither it nor queued
        // trial photos authorize the new automatic processing policy.
        this.version(2).stores({});
        // The previous consent covered a different provider flow. Don't
        // carry queued photos over to a new consent, even after opting in.
        this.version(3)
            .stores({})
            .upgrade(async (tx) => {
                const settings = tx.table('settings');
                const old = await settings.get('device');
                if (old) await settings.put({ ...defaults, gps: old.gps === true });
                await tx
                    .table<Photo>('photos')
                    .where('phase')
                    .anyOf(['pending', 'processing', 'retry_wait', 'blocked'])
                    .modify((p) => {
                        if (p.phase === 'blocked') p.blocked = true;
                        else p.phase = p.phase === 'processing' ? 'unknown' : 'saved';
                        delete p.attemptId;
                    });
            });
        this.version(4).stores({ voices: 'key,created' });
    }
}
export const db = new Collection();
export const prefs = async () => (await db.settings.get('device')) ?? defaults;

export async function addPhoto(file: File, analyze: boolean, capture = false) {
    const options = await prefs();
    const { image, thumb, gps } = await prepare(file, options.gps);
    const here =
        capture && options.gps && !gps
            ? await new Promise<Photo['gps']>((resolve) => {
                  if (!navigator.geolocation) return resolve(null);
                  try {
                      navigator.geolocation.getCurrentPosition(
                          ({ coords }) => resolve({ latitude: coords.latitude, longitude: coords.longitude }),
                          () => resolve(null),
                          { timeout: 5000, maximumAge: 0 },
                      );
                  } catch {
                      resolve(null);
                  }
              })
            : null;
    const id = crypto.randomUUID();
    await db.transaction('rw', db.photos, db.images, db.thumbs, db.settings, async () => {
        const current = await prefs();
        await db.photos.add({
            id,
            created: Date.now(),
            title: '',
            tags: [],
            category: null,
            result: null,
            gps: current.gps ? (gps ?? here) : null,
            phase: analyze && current.consentVersion === consentVersion ? 'pending' : 'saved',
            attempts: 0,
            due: 0,
        });
        await db.images.add({ id, bytes: image });
        await db.thumbs.add({ id, bytes: thumb });
    });
    protectStorage();
    return { id, missingLocation: capture && !gps && !here };
}

export function removePhoto(id: string) {
    return db.transaction('rw', db.photos, db.images, db.thumbs, async () => {
        await db.photos.delete(id);
        await db.images.delete(id);
        await db.thumbs.delete(id);
    });
}
export function clearAll() {
    return db.transaction('rw', db.tables, async () => {
        for (const table of db.tables) await table.clear();
    });
}

export const waiting: Phase[] = ['pending', 'retry_wait', 'processing'];
export const finished = (p: Photo) =>
    !!p.title.trim() && !p.blocked && (p.phase === 'saved' || p.phase === 'completed');
export const canQuiz = finished;

let requested = false;
export function protectStorage() {
    if (requested || !navigator.storage?.persist) return;
    requested = true;
    // Best effort only. Denial must not invalidate a successful local save.
    void (async () => {
        if (!(await navigator.storage.persisted?.())) await navigator.storage.persist();
    })().catch(() => {});
}

export function setPreference(
    change: Pick<Settings, 'gps'> | { consentVersion: number } | { speechConsent: true },
) {
    return db.transaction('rw', db.settings, async () => db.settings.put({ ...(await prefs()), ...change }));
}

export function enqueue(selected: Photo, focus?: Focus, correcting = false) {
    return db.transaction('rw', db.settings, db.photos, async () => {
        const photo = await db.photos.get(selected.id);
        if (
            !photo ||
            (await prefs()).consentVersion !== consentVersion ||
            waiting.includes(photo.phase) ||
            photo.blocked ||
            photo.phase === 'blocked' ||
            photo.phase !== selected.phase ||
            photo.title !== selected.title ||
            photo.category !== selected.category ||
            JSON.stringify(photo.tags) !== JSON.stringify(selected.tags)
        )
            throw new Error('Record changed');
        await db.photos.update(photo.id, { phase: 'pending', attempts: 0, due: 0, focus, correcting });
    });
}

export function cancelPending(id: string) {
    return db.photos
        .where('id')
        .equals(id)
        .filter((p) => p.phase === 'pending' || p.phase === 'retry_wait')
        .modify((p) => {
            p.phase = p.result ? 'completed' : 'saved';
            p.due = 0;
            p.attempts = 0;
            delete p.focus;
            delete p.correcting;
        });
}

// Backfill existing discoveries once in creation order. Serialized across tabs.
// Keep the high-water mark even when an earlier photo is deleted.
export function awardDiscoveries() {
    return db.transaction('rw', db.photos, db.settings, async () => {
        const settings = await prefs();
        const progress = settings.progress ?? { total: 0, seen: [] };
        const seen = new Set(progress.seen);
        const records = await db.photos.orderBy('created').toArray();
        let total = progress.total;
        for (const p of records)
            if (p.achievement) {
                total = Math.max(total, p.achievement.number);
                if (p.achievement.first) seen.add(p.achievement.first);
            }
        for (const p of records) {
            if (p.achievement || !finished(p)) continue;
            const first = p.category && !seen.has(p.category) ? p.category : null;
            if (first) seen.add(first);
            await db.photos.update(p.id, { achievement: { number: ++total, first } });
        }
        if (total !== progress.total || seen.size !== progress.seen.length)
            await db.settings.put({ ...settings, progress: { total, seen: [...seen] } });
    });
}

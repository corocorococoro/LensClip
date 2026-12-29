import { Zip, ZipPassThrough, Unzip, strToU8 } from 'fflate';
import { z } from 'zod';
import { cleanJpeg } from '../shared';
import { db, protectStorage, recordSchema, type Photo } from './db';
import { encode } from './images';

const manifest = z.object({
    format: z.literal('LensClip/1'),
    photos: z.array(recordSchema.extend({ sha256: z.string().length(64) })).max(10000),
});
async function hash(bytes: Uint8Array<ArrayBuffer>) {
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
const nameOf = (id: string) => 'images/' + id + '.jpg';

// STORE avoids recompressing JPEGs. Never export jobs or grant permission on restore.
export class BackupLimit extends Error {}

export async function downloadBackup() {
    const records = await db.photos.toArray();
    const parts: Blob[] = [];
    const photos = [];
    const zip = new Zip((err, chunk) => {
        if (err) throw err;
        parts.push(new Blob([chunk.slice()]));
    });
    function append(path: string, bytes: Uint8Array) {
        const entry = new ZipPassThrough(path);
        zip.add(entry);
        entry.push(bytes, true);
    }
    let total = 0;
    for (const photo of records) {
        const source = await db.images.get(photo.id);
        if (!source) throw new Error('Missing image');
        const bytes = new Uint8Array(source.bytes);
        total += bytes.length;
        if (total > 1024 ** 3 || records.length > 10000) throw new BackupLimit();
        photos.push({ ...recordSchema.parse(photo), sha256: await hash(bytes) });
        append(nameOf(photo.id), bytes);
    }
    const meta = strToU8(JSON.stringify({ format: 'LensClip/1', photos }));
    if (meta.length > 32 * 1024 * 1024) throw new Error('Too large');
    append('manifest.json', meta);
    zip.end();
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(parts, { type: 'application/zip' }));
    link.download = 'LensClip-' + new Date().toISOString().slice(0, 10) + '.zip';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return link.download;
}

export async function restore(file: File) {
    if (file.size > 1100 * 1024 * 1024) throw new Error('Too large');
    const files = new Map<string, Blob>();
    const unzip = new Unzip((entry) => {
        const name = entry.name;
        if (
            entry.compression !== 0 ||
            files.has(name) ||
            files.size > 10000 ||
            !(name === 'manifest.json' || /^images\/[a-f0-9-]{36}\.jpg$/.test(name))
        )
            throw new Error('Unexpected entry');
        const pieces: Blob[] = [];
        let size = 0;
        entry.ondata = (err, chunk, final) => {
            size += chunk.length;
            if (err || size > (name === 'manifest.json' ? 32 : 3) * 1024 * 1024)
                throw new Error('Invalid entry');
            pieces.push(new Blob([chunk.slice()]));
            if (final) files.set(name, new Blob(pieces));
        };
        entry.start();
    });
    for (let offset = 0; offset < file.size; offset += 1024 * 1024) {
        const end = offset + 1024 * 1024;
        unzip.push(new Uint8Array(await file.slice(offset, end).arrayBuffer()), end >= file.size);
    }
    const { photos } = manifest.parse(JSON.parse(await files.get('manifest.json')!.text()));
    if (files.size !== photos.length + 1) throw new Error('File count mismatch');
    const rows: { photo: Photo; image: ArrayBuffer; thumb: ArrayBuffer }[] = [];
    for (const { sha256, ...record } of photos) {
        const name = nameOf(record.id);
        const source = files.get(name);
        if (!source) throw new Error('Missing image');
        files.delete(name);
        const bytes = new Uint8Array(await source.arrayBuffer());
        if ((await hash(bytes)) !== sha256) throw new Error('Checksum mismatch');
        const image = cleanJpeg(bytes).buffer;
        const thumb = (await encode(new Blob([image], { type: 'image/jpeg' }), 320)).image;
        const photo: Photo = {
            ...record,
            phase: record.blocked ? 'blocked' : record.result ? 'completed' : 'saved',
            due: 0,
            attempts: 0,
        };
        rows.push({ photo, image, thumb });
    }
    // Validate the entire file before writing. Restore never overwrites local edits.
    const count = await db.transaction('rw', db.photos, db.images, db.thumbs, async () => {
        let added = 0;
        for (const { photo, image, thumb } of rows) {
            const id = photo.id;
            if (await db.photos.get(id)) continue;
            await db.photos.add(photo);
            await db.images.add({ id, bytes: image });
            await db.thumbs.add({ id, bytes: thumb });
            added++;
        }
        return added;
    });
    if (count) protectStorage();
    return count;
}

import { readImageGps } from '@/lib/imageGps';
import { cleanJpeg, type Box } from '../shared';

// Decode directly so an offline browser does not have to load a blob: URL.
export async function encode(file: Blob, edge: number, thumbnail = false, crop?: Box) {
    const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
    try {
        if (!image.width || !image.height || image.width * image.height > 50_000_000) {
            throw new Error('Unsupported dimensions');
        }
        return {
            image: await resize(image, edge, crop),
            thumb: thumbnail ? await resize(image, 320) : undefined,
        };
    } finally {
        image.close();
    }
}

async function resize(image: ImageBitmap, edge: number, crop: Box = [0, 0, 1000, 1000]) {
    const [top, left, bottom, right] = crop;
    const sx = Math.floor((image.width * left) / 1000);
    const sy = Math.floor((image.height * top) / 1000);
    const width = Math.ceil((image.width * right) / 1000) - sx;
    const height = Math.ceil((image.height * bottom) / 1000) - sy;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, edge / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    try {
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(image, sx, sy, width, height, 0, 0, canvas.width, canvas.height);
        const jpeg = await new Promise<Blob>((resolve, reject) =>
            canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Encoding failed'))), 'image/jpeg', 0.84),
        );
        return cleanJpeg(new Uint8Array(await jpeg.arrayBuffer()), edge).buffer;
    } finally {
        canvas.width = canvas.height = 0;
    }
}

export async function prepare(file: File, gpsEnabled: boolean) {
    if (!file.size || file.size > 25 * 1024 * 1024) throw new Error('Size');
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    const sig = String.fromCharCode(...header);
    if (
        !(header[0] === 255 && header[1] === 216 && header[2] === 255) &&
        !(header[0] === 137 && sig.slice(1, 4) === 'PNG') &&
        !(sig.startsWith('RIFF') && sig.endsWith('WEBP')) &&
        !sig.startsWith('GIF8')
    )
        throw new Error('Format');
    const gps = gpsEnabled ? readImageGps(await file.arrayBuffer()) : null;
    const { image, thumb } = await encode(file, 1600, true);
    return { gps, image, thumb: thumb! };
}

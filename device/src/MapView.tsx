import { useEffect, useRef } from 'react';
import { L, streetTiles } from '@/lib/streetMap';
import { db, type Photo } from './db';
import { place } from './navigation';

export default function MapView({ photos }: { photos: Photo[] }) {
    const node = useRef<HTMLDivElement>(null);
    const located = photos.filter((p) => p.gps);
    const online = navigator.onLine;
    useEffect(() => {
        if (!node.current) return;
        const entry = place;
        let alive = true;
        const blobs: string[] = [];
        const map = L.map(node.current);
        const group = L.featureGroup().addTo(map);
        streetTiles().addTo(map);
        for (const photo of photos) {
            if (!photo.gps) continue;
            const link = document.createElement('a');
            link.style.overflowWrap = 'anywhere';
            link.textContent = photo.title || '写真を見る';
            link.href = '#/photo/' + photo.id;
            const image = document.createElement('img');
            image.className =
                'h-full w-full rounded-xl border-2 border-white bg-brand-primary object-cover shadow-lg';
            image.alt = '';
            const icon = L.divIcon({ html: image, className: 'photo-pin', iconSize: [44, 44] });
            L.marker([photo.gps.latitude, photo.gps.longitude], {
                icon,
                title: link.textContent,
                alt: link.textContent,
            })
                .bindPopup(link)
                .addTo(group);
            void db.thumbs
                .get(photo.id)
                .then((row) => {
                    if (!alive || !row) return;
                    const url = URL.createObjectURL(new Blob([row.bytes], { type: 'image/jpeg' }));
                    blobs.push(url);
                    image.src = url;
                })
                .catch(() => {
                    /* The pin and link still work without a preview. */
                });
        }
        if (entry.map) map.setView([entry.map.lat, entry.map.lng], entry.map.zoom);
        else map.fitBounds(group.getBounds(), { padding: [27, 27], maxZoom: 15 });
        map.on('moveend', () => {
            const { lat, lng } = map.getCenter();
            entry.map = { lat, lng, zoom: map.getZoom() };
        });
        return () => {
            alive = false;
            blobs.forEach((url) => URL.revokeObjectURL(url));
            map.remove();
        };
    }, [photos, online]);
    if (!located.length)
        return (
            <p className="panel">
                撮影場所を記録した写真がありません。「
                <a className="underline" href="#/settings">
                    設定
                </a>
                」で「撮影場所を保存」をオンにすると、これから追加する写真が対象になります。
            </p>
        );
    if (!online) return <p>地図を見るにはインターネット接続が必要です。</p>;
    return (
        <>
            <p className="note">
                撮影場所がある写真 {located.length}枚。表示範囲の地図をOpenStreetMapから取得します。
            </p>
            <div ref={node} className="device-map isolate overflow-hidden rounded-2xl" />
        </>
    );
}

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { Photo } from './db';

export default function MapView({ photos }: { photos: Photo[] }) {
    const node = useRef<HTMLDivElement>(null);
    const located = photos.filter((p) => p.gps);
    useEffect(() => {
        if (!node.current) return;
        const map = L.map(node.current);
        const group = L.featureGroup().addTo(map);
        L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
        }).addTo(map);
        for (const photo of photos) {
            if (!photo.gps) continue;
            const link = document.createElement('a');
            link.style.overflowWrap = 'anywhere';
            link.textContent = photo.title || '写真を見る';
            link.href = '#/photo/' + photo.id;
            L.circleMarker([photo.gps.latitude, photo.gps.longitude], {
                radius: 10,
                color: '#0f766e',
                fillOpacity: 0.7,
            })
                .bindPopup(link)
                .addTo(group);
        }
        map.fitBounds(group.getBounds(), { padding: [25, 25], maxZoom: 15 });
        return () => {
            map.remove();
        };
    }, [photos]);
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
    if (!navigator.onLine) return <p>地図を見るにはインターネット接続が必要です。</p>;
    return (
        <>
            <p className="note">
                撮影場所がある写真 {located.length}枚。表示範囲の地図をOpenStreetMapから取得します。
            </p>
            <div ref={node} className="device-map isolate overflow-hidden rounded-2xl" />
        </>
    );
}

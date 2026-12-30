import { useEffect, useRef, useState } from 'react';
import type { ImageGps } from '@/lib/imageGps';

function Preview({ latitude, longitude }: ImageGps) {
    const node = useRef<HTMLDivElement>(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        const container = node.current;
        if (!container || failed) return;
        let disposed = false;
        let map: import('leaflet').Map | undefined;

        async function show(target: HTMLDivElement) {
            const { L, streetTiles } = await import('@/lib/streetMap');
            if (disposed) return;
            map = L.map(target, {
                center: [latitude, longitude],
                zoom: 15,
                zoomControl: false,
                dragging: false,
                scrollWheelZoom: false,
                doubleClickZoom: false,
                touchZoom: false,
                boxZoom: false,
                keyboard: false,
            });
            map.attributionControl.setPrefix(false);
            streetTiles()
                .on('tileerror', () => {
                    if (!disposed) setFailed(true);
                })
                .addTo(map);
        }

        // Wait until the map is visible before requesting the surrounding area.
        const observer = new IntersectionObserver(([entry]) => {
            if (!entry.isIntersecting || disposed) return;
            observer.disconnect();
            show(container).catch(() => {
                if (!disposed) setFailed(true);
            });
        });
        observer.observe(container);
        return () => {
            disposed = true;
            observer.disconnect();
            map?.remove();
        };
    }, [latitude, longitude, failed]);

    if (failed)
        return (
            <div className="flex h-40 flex-col items-center justify-center bg-brand-canvas text-sm">
                <p>地図を読み込めませんでした。</p>
                <button
                    type="button"
                    className="min-h-11 font-bold text-brand-primary-dark"
                    onClick={() => setFailed(false)}
                >
                    もう一度読み込む
                </button>
            </div>
        );

    return (
        <div className="relative isolate h-40 bg-brand-sand-soft">
            <div ref={node} className="h-full" />
            <svg
                aria-hidden="true"
                className="pointer-events-none absolute bottom-1/2 left-1/2 z-[400] -translate-x-1/2 text-brand-primary drop-shadow"
                width="34"
                height="40"
                viewBox="0 0 34 40"
            >
                <path
                    d="M17 38S2 26 2 17a15 15 0 1 1 30 0c0 9-15 21-15 21Z"
                    fill="currentColor"
                    stroke="white"
                    strokeWidth="2.5"
                />
                <circle cx="17" cy="17" r="5" fill="white" />
            </svg>
        </div>
    );
}

type Props = ImageGps & { online?: boolean; className?: string };

export default function LocationMap({ latitude, longitude, online = true, className = '' }: Props) {
    return (
        <section className={`overflow-hidden rounded-xl border border-brand-line bg-white ${className}`}>
            <h2 className="px-3 py-2 font-bold">みつけたばしょ</h2>
            {online ? (
                <Preview latitude={latitude} longitude={longitude} />
            ) : (
                <p className="px-3 pb-2 text-sm text-brand-muted">地図を見るにはインターネット接続が必要です。</p>
            )}
            <a
                href={`https://www.google.com/maps?q=${latitude},${longitude}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block min-h-11 border-t border-brand-line py-3 text-center text-sm font-bold text-brand-primary-dark hover:bg-brand-primary-soft"
            >
                Google マップでひらく →
            </a>
        </section>
    );
}

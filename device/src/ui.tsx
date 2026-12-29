import { useLiveQuery } from 'dexie-react-hooks';
import { createContext, useContext, useEffect, useState } from 'react';
import { categories } from '../shared';
import { db, type Phase, type Photo } from './db';

export function usePicture(id: string, small = false) {
    const row = useLiveQuery(() => (small ? db.thumbs : db.images).get(id), [id, small]);
    const [image, setImage] = useState<{ id: string; url: string }>();
    useEffect(() => {
        if (!row || row.id !== id) return;
        const url = URL.createObjectURL(new Blob([row.bytes], { type: 'image/jpeg' }));
        setImage({ id, url });
        return () => URL.revokeObjectURL(url);
    }, [row, id]);
    return image?.id === id ? image.url : undefined;
}

export const label: Record<Phase, string> = {
    saved: '図鑑に保存しました',
    pending: '分析待ち',
    processing: '調べています',
    completed: '図鑑に保存しました',
    failed: '調べられませんでした',
    unidentified: '名前は分かりませんでした。',
    blocked: '安全性を確認できません',
    retry_wait: '再試行待ち',
    unknown: '結果を確認できません',
    unavailable: 'AIは現在利用できません',
};
export const date = (n: number) =>
    new Date(n).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric' });
export const month = (n: number) =>
    new Date(n).toLocaleDateString('ja-JP', { year: 'numeric', month: 'long' });
export function PhotoDate({ photo, position }: { photo: Photo; position?: number }) {
    if (photo.title) return <>{date(photo.created)}</>;
    const added = new Date(photo.created);
    return (
        <>
            <span aria-hidden="true">{date(photo.created)}</span>
            <span className="sr-only">
                名前なし、{date(photo.created)}
                {added.getHours()}時{added.getMinutes()}分に追加した写真
                {position && `、${position}枚目`}
            </span>
        </>
    );
}

export const colors = {
    animal: '#f97316',
    insect: '#84cc16',
    plant: '#22c55e',
    food: '#f43f5e',
    vehicle: '#3b82f6',
    place: '#a855f7',
    tool: '#f59e0b',
    other: '#94a3b8',
} satisfies Record<keyof typeof categories, string>;
export const thresholds = [10, 50, 100, 250, 500];
export const Milestones = createContext(new Map<string, string[]>());

// Derive these from the current collection, including restored records, without writing to IndexedDB.
export function milestones(photos: Photo[]) {
    const badges = new Map<string, string[]>();
    const seen = new Set<Photo['category']>();
    let count = 0;
    for (let i = photos.length - 1; i >= 0; i--) {
        const p = photos[i];
        if (!p.title || (!p.result && p.phase !== 'saved')) continue;
        count++;
        const labels = [];
        if (count === 1) labels.push('図鑑の最初の1枚');
        if (thresholds.includes(count)) labels.push(count + '件目の発見');
        if (p.category && !seen.has(p.category)) {
            if (count > 1) labels.push('はじめての' + categories[p.category]);
            seen.add(p.category);
        }
        if (labels.length) badges.set(p.id, labels);
    }
    return badges;
}

export function Thumbnail({ photo }: { photo: Photo }) {
    const url = usePicture(photo.id, true);
    return url ? (
        <img
            loading="lazy"
            src={url}
            alt=""
            width={320}
            height={320}
            className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.02]"
        />
    ) : null;
}

function Card({ photo, position, compact }: { photo: Photo; position: number; compact: boolean }) {
    const milestone = useContext(Milestones).get(photo.id)?.[0];
    const status = !['saved', 'completed', 'unidentified'].includes(photo.phase);
    return (
        <a
            href={'#/photo/' + photo.id}
            className="group block min-w-0 overflow-hidden rounded-2xl border border-brand-line bg-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-sand/80 hover:shadow-surface active:scale-[0.99]"
        >
            <div className="relative aspect-square overflow-hidden bg-brand-sand-soft">
                <Thumbnail photo={photo} />
                {!compact && photo.category && (
                    <span className="absolute left-2 top-2 inline-flex max-w-[calc(100%-1rem)] items-center gap-1.5 truncate rounded-full bg-white/95 px-2 py-1 text-[10px] font-bold text-brand-ink shadow-sm backdrop-blur-md">
                        <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: colors[photo.category] }}
                        />
                        {categories[photo.category]}
                    </span>
                )}
                {milestone && (
                    <span className="absolute bottom-2 left-2 rounded-full bg-white/95 px-2 py-1 text-[10px] font-bold text-brand-primary-dark shadow-sm backdrop-blur-md">
                        ✦ {milestone.endsWith('件目の発見') ? milestone.replace('の発見', '') : 'はじめて'}
                    </span>
                )}
            </div>
            <div className={compact ? 'px-2.5 py-2' : 'px-3 py-2.5'}>
                <p className={(compact ? 'text-xs' : 'text-sm') + ' truncate font-bold text-brand-ink'}>
                    {photo.title || <PhotoDate photo={photo} position={position} />}
                </p>
                {status && (
                    <p role="status" className="mt-1 text-xs font-semibold text-brand-primary-dark">
                        {label[photo.phase]}
                    </p>
                )}
            </div>
        </a>
    );
}
export function Grid({ photos, compact = false }: { photos: Photo[]; compact?: boolean }) {
    return (
        <div className={compact ? 'grid grid-cols-3 gap-2.5' : 'grid grid-cols-2 gap-3'}>
            {photos.map((p, i) => (
                <Card photo={p} position={i + 1} compact={compact} key={p.id} />
            ))}
        </div>
    );
}
export function useLocalVoice() {
    const [error, setError] = useState(false);
    useEffect(() => {
        window.speechSynthesis?.getVoices();
        return () => window.speechSynthesis?.cancel();
    }, []);
    function speak(text: string) {
        const engine = window.speechSynthesis;
        const voice = engine?.getVoices().find((v) => v.localService && /^en[-_]/i.test(v.lang));
        if (!voice) return setError(true);
        const line = new SpeechSynthesisUtterance(text);
        line.voice = voice;
        line.lang = voice.lang;
        line.onerror = () => setError(true);
        setError(false);
        engine.cancel();
        engine.speak(line);
    }
    return { speak, error };
}

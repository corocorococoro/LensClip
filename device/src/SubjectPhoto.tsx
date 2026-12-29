import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { colors } from './ui';
import { categories, type Box } from '../shared';
import { waiting, type Photo, type Focus } from './db';
import { clamp, selection } from './subject';

function frame([top, left, bottom, right]: Box): CSSProperties {
    return {
        top: top / 10 + '%',
        left: left / 10 + '%',
        width: (right - left) / 10 + '%',
        height: (bottom - top) / 10 + '%',
    };
}

// Only the initial view expires. Manual toggles last for this visit.
function RecognitionFrame({ box, selecting }: { box: Box; selecting: boolean }) {
    const [mode, setMode] = useState<'initial' | 'shown' | 'hidden'>('initial');
    useEffect(() => {
        if (selecting && mode === 'initial') setMode('hidden');
    }, [selecting, mode]);

    if (selecting) return null;
    const visible = mode !== 'hidden';
    return (
        <button
            type="button"
            aria-label="認識した範囲を表示"
            aria-pressed={visible}
            className="absolute inset-0 touch-manipulation focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-primary"
            onClick={() => setMode(visible ? 'hidden' : 'shown')}
        >
            <span
                aria-hidden="true"
                data-testid="subject-frame"
                className={`pointer-events-none absolute rounded-lg border-2 border-white ${mode === 'initial' ? 'recognition-pulse' : ''}`}
                hidden={!visible}
                onAnimationEnd={() => setMode((current) => (current === 'initial' ? 'hidden' : current))}
                style={{ ...frame(box), boxShadow: '0 0 0 1px #08776e, inset 0 0 0 1px #08776e' }}
            />
        </button>
    );
}

export default function SubjectPhoto({
    url,
    photo,
    selectable,
    choosing,
    setChoosing,
    editCategory,
    select,
}: {
    url?: string;
    photo: Photo;
    selectable: boolean;
    choosing: boolean;
    setChoosing: (value: boolean) => void;
    editCategory?: () => void;
    select: (focus: Focus) => void;
}) {
    const [point, setPoint] = useState<Focus>();
    const [ratio, setRatio] = useState<number>();
    const pending = waiting.includes(photo.phase);
    const selecting = selectable && choosing;
    const preview = selecting ? point : undefined;
    useEffect(() => {
        if (!selecting) setPoint(undefined);
    }, [selecting]);
    const controls = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (preview) controls.current?.scrollIntoView({ block: 'nearest' });
    }, [preview]);
    const focus = pending ? photo.focus : preview;
    const box = photo.result?.box_2d;
    const showLabels = !selecting && !pending;
    if (!url)
        return (
            <div className="aspect-square w-full rounded-2xl bg-brand-sand-soft" role="status">
                写真を読み込んでいます
            </div>
        );
    return (
        <div className="space-y-3">
            <div className="relative flex aspect-square w-full items-center justify-center overflow-hidden rounded-2xl border border-brand-line bg-brand-sand-soft shadow-surface">
                <div
                    className="relative overflow-hidden"
                    style={{ width: Math.min(1, ratio ?? 1) * 100 + '%' }}
                >
                    <img
                        src={url}
                        className="block h-auto max-h-full w-full object-contain"
                        alt={photo.title || '選んだ写真'}
                        onLoad={(e) => setRatio(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
                    />
                    {ratio !== undefined && box && !pending && (
                        <RecognitionFrame box={box} selecting={selecting} />
                    )}
                    {focus && (
                        <span
                            aria-hidden="true"
                            data-testid="selection-frame"
                            className="pointer-events-none absolute rounded-lg border-2 border-white"
                            style={{
                                ...frame(selection(focus)),
                                boxShadow: '0 0 0 100vmax rgb(0 0 0 / 48%)',
                            }}
                        />
                    )}
                    {focus && (
                        <span
                            aria-hidden="true"
                            className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-brand-primary-dark shadow"
                            style={{ left: focus.x / 10 + '%', top: focus.y / 10 + '%' }}
                        />
                    )}
                    {selecting && (
                        <button
                            type="button"
                            aria-label="写真の中で調べたいものを選ぶ"
                            aria-describedby="subject-hint"
                            className="absolute inset-0 cursor-crosshair rounded-2xl focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-brand-primary"
                            onClick={(e) => {
                                if (e.detail === 0) {
                                    setPoint(point ?? { x: 500, y: 500 });
                                    return;
                                }
                                const rect = e.currentTarget.getBoundingClientRect();
                                setPoint({
                                    x: clamp((1000 * (e.clientX - rect.left)) / rect.width),
                                    y: clamp((1000 * (e.clientY - rect.top)) / rect.height),
                                });
                            }}
                            onKeyDown={(e) => {
                                const x = e.key === 'ArrowRight' ? 40 : e.key === 'ArrowLeft' ? -40 : 0;
                                const y = e.key === 'ArrowDown' ? 40 : e.key === 'ArrowUp' ? -40 : 0;
                                if (!x && !y) return;
                                e.preventDefault();
                                setPoint({
                                    x: clamp((point?.x ?? 500) + x),
                                    y: clamp((point?.y ?? 500) + y),
                                });
                            }}
                        />
                    )}
                </div>

                {showLabels && photo.category && (
                    <button
                        className="absolute left-3 top-3 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-white/95 px-3 py-1.5 text-sm font-bold shadow-sm backdrop-blur-md"
                        disabled={!editCategory}
                        onClick={editCategory}
                    >
                        <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: colors[photo.category] }}
                        />
                        {categories[photo.category]}
                        {editCategory && <Pencil />}
                    </button>
                )}
                {showLabels && photo.title && (
                    <a
                        href={
                            'https://www.google.com/search?tbm=isch&safe=active&q=' +
                            encodeURIComponent(photo.title)
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        aria-label="Googleの画像で見比べる"
                        className="absolute bottom-3 right-3 flex min-h-10 items-center gap-1.5 rounded-full bg-white/95 py-1.5 pl-2.5 pr-3 text-xs font-bold shadow-sm backdrop-blur-sm"
                    >
                        <svg
                            width="15"
                            height="15"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <circle cx="11" cy="11" r="7" />
                            <path d="m20 20-4-4" />
                        </svg>
                        画像で見比べる
                    </a>
                )}
            </div>
            {selecting && (
                <p id="subject-hint" className="note">
                    {preview
                        ? photo.title || photo.tags.length || photo.category
                            ? '枠の中だけを送ります。判定できたら、今の記録を更新します。'
                            : '枠の中だけを送ります。'
                        : '調べたいものをタップしてください。'}
                    <span className="sr-only">矢印キーで位置を調整できます。</span>
                </p>
            )}
            {selecting && (
                <div ref={controls} className="flex gap-2">
                    {preview && (
                        <button
                            className="action grow"
                            onClick={() => {
                                setChoosing(false);
                                setPoint(undefined);
                                select(preview);
                            }}
                        >
                            この範囲を調べる
                        </button>
                    )}
                    <button
                        className="soft"
                        onClick={() => {
                            setChoosing(false);
                            setPoint(undefined);
                        }}
                    >
                        やめる
                    </button>
                </div>
            )}
        </div>
    );
}
export function Pencil() {
    return (
        <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            stroke="currentColor"
            fill="none"
            strokeWidth="2"
            aria-hidden="true"
        >
            <path d="m4 16-1 5 5-1L21 7l-4-4Z M14 6l4 4" />
        </svg>
    );
}

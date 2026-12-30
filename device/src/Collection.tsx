import { lazy, Suspense, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSpeech } from './Speech';
import ViewModeSwitcher from '@/Components/ViewModeSwitcher';
import QuizFlipCard from '@/Components/QuizFlipCard';
import type { LibraryViewMode } from '@/types/models';
import { categories } from '../shared';
import { canQuiz, type Photo, waiting } from './db';
import { Milestones, colors, thresholds, Thumbnail, Grid, month, PhotoDate, usePicture } from './ui';

const MapView = lazy(() => import('./MapView'));

function CategoryTile({ name, items, open }: { name: string; items: Photo[]; open: () => void }) {
    const id = items[0].category;
    const next = thresholds.find((n) => n > items.length);
    return (
        <button
            type="button"
            onClick={open}
            className="group min-w-0 overflow-hidden rounded-2xl border border-brand-line bg-white text-left shadow-sm transition hover:border-brand-sand hover:shadow-surface active:scale-[0.99]"
        >
            <div className="grid aspect-[16/10] grid-cols-2 grid-rows-2 gap-px overflow-hidden bg-brand-line">
                {items.slice(0, 3).map((photo, i) => (
                    <div
                        key={photo.id}
                        className={
                            'min-h-0 overflow-hidden ' +
                            (items.length === 1
                                ? 'col-span-2 row-span-2'
                                : i === 0 || items.length === 2
                                  ? 'row-span-2'
                                  : '')
                        }
                    >
                        <Thumbnail photo={photo} />
                    </div>
                ))}
            </div>
            <div className="flex items-center justify-between gap-1 p-3.5">
                <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold">
                        <span
                            className="h-2 w-2 rounded-full"
                            style={{ backgroundColor: id ? colors[id] : colors.other }}
                        />
                        {name}
                    </h3>
                    <p className="mt-1 pl-4 text-xs text-brand-muted">{items.length}件の発見</p>
                    {next && (
                        <div className="mt-1.5 pl-4">
                            <div className="h-1 max-w-[120px] overflow-hidden rounded-full bg-brand-line">
                                <div
                                    className="h-full bg-brand-primary"
                                    style={{ width: (items.length / next) * 100 + '%' }}
                                />
                            </div>
                            <p className="mt-1 text-[10px] text-brand-muted">
                                あと{next - items.length}件で{next}件
                            </p>
                        </div>
                    )}
                </div>
                <span className="text-brand-muted" aria-hidden="true">
                    ›
                </span>
            </div>
        </button>
    );
}

export function Library({ photos }: { photos: Photo[] }) {
    const [query, setQuery] = useState('');
    const [mode, setMode] = useState<LibraryViewMode>('date');
    const [pending, setPending] = useState(false);
    const [limit, setLimit] = useState(60);
    const [category, setCategory] = useState('');
    const [tag, setTag] = useState('');
    const tags = Array.from(new Set(photos.flatMap((p) => p.tags)));
    const active = photos.filter((p) => waiting.includes(p.phase)).length;
    const matches = photos.filter(
        (p) =>
            (!pending || waiting.includes(p.phase)) &&
            (!tag || p.tags.includes(tag)) &&
            [p.title, ...p.tags, p.category && categories[p.category], p.result?.description]
                .filter(Boolean)
                .join(' ')
                .toLowerCase()
                .includes(query.trim().toLowerCase()),
    );
    const groups = new Map<string, Photo[]>();
    for (const p of mode === 'date' ? matches.slice(0, limit) : matches) {
        const name = mode === 'date' ? month(p.created) : p.category ? categories[p.category] : '未分類';
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name)!.push(p);
    }
    const selected = groups.get(category);
    function reset() {
        setLimit(60);
        setCategory('');
    }
    return (
        <section>
            <div className="mb-5 flex items-center justify-between">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">図鑑</h1>
                <span className="note">{(selected ?? matches).length}枚</span>
            </div>
            <div className="mb-6">
                <ViewModeSwitcher
                    currentMode={mode}
                    onModeChange={(m) => {
                        setMode(m);
                        setTag('');
                        reset();
                    }}
                />
            </div>
            {(active > 0 || pending) && (
                <button
                    className="mb-3 min-h-11 text-sm font-bold text-brand-primary-dark"
                    aria-pressed={pending}
                    onClick={() => {
                        setPending(!pending);
                        reset();
                    }}
                >
                    {pending ? '← 図鑑の表示に戻る' : '調べている写真 ' + active + '件 →'}
                </button>
            )}
            <div className="relative mb-5">
                <input
                    type="search"
                    aria-label="図鑑を検索"
                    className="lens-field min-h-12 py-3 pl-11 pr-4"
                    placeholder="名前で探す"
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        reset();
                    }}
                />
                <svg
                    className="absolute left-3.5 top-1/2 h-5 w-5 -translate-y-1/2 text-brand-muted"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                >
                    <circle cx="11" cy="11" r="7" />
                    <path d="m20 20-4-4" />
                </svg>
            </div>
            {mode === 'date' && tags.length > 0 && (
                <div
                    className="scrollbar-hide -mx-4 mb-7 flex gap-2 overflow-x-auto px-4 pb-1"
                    role="group"
                    aria-label="タグでフィルタ"
                >
                    {tags.map((t) => (
                        <button
                            key={t}
                            className="shrink-0 rounded-full border border-brand-line bg-white px-3 py-2 text-sm font-bold aria-pressed:bg-brand-primary-dark aria-pressed:text-white"
                            aria-pressed={tag === t}
                            onClick={() => {
                                setTag(t === tag ? '' : t);
                                reset();
                            }}
                        >
                            #{t}
                        </button>
                    ))}
                </div>
            )}
            {!matches.length ? (
                <p className="panel">
                    {photos.length
                        ? '条件に合う写真はありません。'
                        : 'まだ写真がありません。下の「撮る・選ぶ」から追加できます。'}
                </p>
            ) : mode === 'map' ? (
                <Suspense fallback={<p>地図を準備しています</p>}>
                    <MapView photos={matches} />
                </Suspense>
            ) : mode === 'category' && !selected ? (
                <section>
                    <div className="mb-4 flex items-baseline justify-between">
                        <h2 className="lens-section-title">カテゴリ</h2>
                        <span className="text-xs text-brand-muted">見つけたものを種類ごとに</span>
                    </div>
                    <div className="grid grid-cols-2 items-start gap-3">
                        {Array.from(groups, ([name, items]) => (
                            <CategoryTile
                                key={name}
                                name={name}
                                items={items}
                                open={() => setCategory(name)}
                            />
                        ))}
                    </div>
                </section>
            ) : (
                <div className="space-y-9">
                    {selected ? (
                        <section>
                            <button
                                className="mb-3 min-h-11 text-sm font-bold text-brand-primary-dark"
                                onClick={reset}
                            >
                                ← カテゴリ一覧に戻る
                            </button>
                            <h2 className="lens-section-title mb-4">{category}</h2>
                            <Grid photos={selected.slice(0, limit)} />
                        </section>
                    ) : (
                        Array.from(groups, ([name, items]) => (
                            <section key={name}>
                                <div className="mb-4 flex items-baseline justify-between gap-4">
                                    <h2 className="text-lg font-bold tracking-tight">{name}</h2>
                                    <a
                                        className="text-sm font-bold text-brand-primary-dark"
                                        href={'#/magazine/' + items[0].created}
                                    >
                                        この月の号 →
                                    </a>
                                </div>
                                <Grid photos={items} />
                            </section>
                        ))
                    )}
                    {limit < (selected ?? matches).length && (
                        <button className="soft" onClick={() => setLimit(limit + 60)}>
                            もっと見る
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

function PagePhoto({ photo, position }: { photo: Photo; position: number }) {
    const badges = useContext(Milestones).get(photo.id);
    return (
        <a
            href={'#/photo/' + photo.id}
            className="block break-inside-avoid overflow-hidden rounded-2xl border border-brand-line bg-white shadow-sm"
        >
            <div className="aspect-square overflow-hidden bg-brand-sand-soft">
                <Thumbnail photo={photo} />
            </div>
            <div className="break-words px-3.5 py-3">
                <p className="text-[11px] font-semibold text-brand-muted">
                    <PhotoDate photo={photo} position={position} />
                </p>
                {photo.title && <h2 className="mt-0.5 font-bold">{photo.title}</h2>}
                {photo.category && (
                    <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-bold ring-1 ring-brand-line">
                        <span
                            className="print-exact h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: colors[photo.category] }}
                        />
                        {categories[photo.category]}
                    </span>
                )}
                {badges?.map((b) => (
                    <span
                        key={b}
                        className="print-exact mt-1.5 inline-flex rounded-full bg-brand-primary-soft px-2 py-0.5 text-[11px] font-bold text-brand-primary-dark"
                    >
                        ✦ {b}
                    </span>
                ))}
                {photo.title && photo.result && (
                    <p className="mt-1.5 text-xs leading-relaxed text-brand-muted">
                        {photo.result.description}
                    </p>
                )}
            </div>
        </a>
    );
}

function Cover({ issue, current }: { issue: Photo[]; current: string }) {
    const photo = issue.find((p) => p.title) ?? issue[0];
    const url = usePicture(photo.id);
    return (
        <section
            aria-label="表紙"
            className="print-exact mb-8 break-after-page break-inside-avoid overflow-hidden rounded-3xl border border-brand-line bg-white shadow-surface"
        >
            <div className="bg-brand-primary-soft px-6 pb-5 pt-7 text-center">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">
                    月刊図鑑 <span className="whitespace-nowrap">{current}号</span>
                </h1>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                    <span className="rounded-full bg-white px-4 py-1.5 text-sm font-bold text-brand-primary-dark shadow-sm">
                        はっけん {issue.length} けん
                    </span>
                    {month(Date.now()) === current && (
                        <span className="rounded-full bg-brand-cream px-4 py-1.5 text-sm font-bold text-amber-700 shadow-sm">
                            今月の発見を追加中
                        </span>
                    )}
                </div>
            </div>
            <div className="px-6 pb-7 pt-5">
                {url && (
                    <img
                        src={url}
                        alt={photo.title || '今月の表紙'}
                        className="aspect-square w-full print:mx-auto print:max-w-md rounded-2xl object-cover shadow-surface"
                    />
                )}
            </div>
        </section>
    );
}
export function Magazine({ photos, initial }: { photos: Photo[]; initial?: string }) {
    const months = Array.from(new Set(photos.map((p) => month(p.created))));
    const [choice, setChoice] = useState(initial ? month(Number(initial)) : '');
    const current = months.includes(choice) ? choice : months[0];
    if (!current) return <p>まだ写真がありません。</p>;
    const issue = photos.filter((p) => month(p.created) === current);
    return (
        <section>
            <div className="mb-5 flex justify-between print:hidden">
                <select
                    aria-label="号を選ぶ"
                    className="rounded-xl border-brand-line"
                    value={current}
                    onChange={(e) => setChoice(e.target.value)}
                >
                    {months.map((m) => (
                        <option key={m}>{m}</option>
                    ))}
                </select>
                <button onClick={() => window.print()} className="soft">
                    印刷・PDF保存
                </button>
            </div>
            <Cover issue={issue} current={current} />
            <div className="grid grid-cols-2 gap-3">
                {issue.map((p, i) => (
                    <PagePhoto key={p.id} photo={p} position={i + 1} />
                ))}
            </div>
        </section>
    );
}

function Question({ photo }: { photo: Photo }) {
    const url = usePicture(photo.id);
    const [flipped, setFlipped] = useState(false);
    const answer = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        if (flipped) answer.current?.scrollIntoView({ block: 'start' });
    }, [flipped]);
    const speech = useSpeech(flipped ? photo.result?.english : undefined);
    return (
        <>
            <QuizFlipCard
                question={{
                    id: photo.id,
                    title: photo.title,
                    image_url: url ?? null,
                    category: photo.category,
                    english_name: photo.result?.english ?? null,
                    kid_friendly: photo.result?.description ?? null,
                    fun_fact: photo.result?.facts[0] ?? null,
                }}
                category={
                    photo.category
                        ? {
                              id: photo.category,
                              name: categories[photo.category],
                              color: colors[photo.category],
                          }
                        : undefined
                }
                answerRef={answer}
                rememberedLabel="おぼえてた！"
                onFlip={() => setFlipped(!flipped)}
                flipped={flipped}
                playTts={speech.speak}
                ttsLoading={speech.loading}
                ttsError={!!speech.error}
            />
            {flipped && speech.feedback}
        </>
    );
}

export function Quiz({ photos }: { photos: Photo[] }) {
    const [index, setIndex] = useState(0);

    const eligible = useMemo(() => photos.filter(canQuiz), [photos]);
    const [filter, setFilter] = useState('');
    const options = Array.from(new Set(eligible.map((p) => p.category).filter((id) => id !== null)));
    const active = options.find((id) => id === filter);
    const questions = active ? eligible.filter((p) => p.category === active) : eligible;
    const current = questions[index];
    return (
        <section className="[overflow-wrap:anywhere]">
            <div className="mb-6 flex items-end justify-between gap-4">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">発見クイズ</h1>
                {current && (
                    <span className="shrink-0 rounded-full bg-brand-primary-soft px-3 py-1.5 text-sm font-bold tabular-nums text-brand-primary-dark">
                        {index + 1} / {questions.length}
                    </span>
                )}
            </div>
            {options.length > 0 && (
                <div
                    className="scrollbar-hide mb-6 flex gap-2 overflow-x-auto pb-1"
                    role="group"
                    aria-label="カテゴリで選ぶ"
                >
                    {[null, ...options].map((id) => (
                        <button
                            key={id ?? 'all'}
                            aria-pressed={id === (active ?? null)}
                            onClick={() => {
                                setFilter(id ?? '');
                                setIndex(0);
                            }}
                            className="shrink-0 rounded-full border border-brand-line bg-white px-4 py-2 text-sm font-bold aria-pressed:bg-brand-primary-dark aria-pressed:text-white"
                        >
                            {id ? categories[id] : 'すべて'}
                        </button>
                    ))}
                </div>
            )}
            {!questions.length ? (
                <p>今は出題できる写真がありません。</p>
            ) : current ? (
                <Question key={current.id} photo={current} />
            ) : (
                <div className="lens-surface flex flex-col items-center gap-4 px-6 py-12 text-center">
                    <span className="text-5xl" aria-hidden="true">
                        🎉
                    </span>
                    <h2 className="text-2xl font-bold">また見返そう</h2>
                    <button className="soft" onClick={() => setIndex(0)}>
                        もう一度遊ぶ
                    </button>
                </div>
            )}
            <div className="mt-6 flex flex-col items-center gap-3">
                {current && (
                    <button
                        className="min-h-11 rounded-full bg-brand-primary px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                        onClick={() => {
                            setIndex(index + 1);
                            window.scrollTo(0, 0);
                        }}
                    >
                        {index + 1 === questions.length ? 'クイズを終える' : '次の写真へ'}
                    </button>
                )}
                <a className="min-h-11 py-3 text-sm font-bold text-brand-primary-dark" href="#/library">
                    図鑑へ戻る
                </a>
            </div>
        </section>
    );
}

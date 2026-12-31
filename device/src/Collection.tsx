import { place } from './navigation';
import { lazy, Suspense, useContext, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useSpeech } from './Speech';
import ViewModeSwitcher from '@/Components/ViewModeSwitcher';
import QuizFlipCard from '@/Components/QuizFlipCard';
import type { LibraryViewMode } from '@/types/models';
import { categories } from '../shared';
import { finished, canQuiz, type Photo, waiting } from './db';
import { Milestones, colors, thresholds, Thumbnail, Grid, month, PhotoDate, usePicture } from './ui';

const MapView = lazy(() => import('./MapView'));

function CategoryTile({ name, items, open }: { name: string; items: Photo[]; open: () => void }) {
    const id = items[0].category;
    const next = thresholds.find((n) => n > items.length);
    return (
        <button
            type="button"
            onClick={open}
            className="group min-w-0 overflow-hidden rounded-xl border border-brand-line bg-white text-left transition hover:border-brand-sand active:scale-[0.99]"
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
            <div className="flex items-center justify-between gap-1 p-3">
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

export function Library({ photos, activeCount }: { photos: Photo[]; activeCount: number }) {
    const initial = place.library;
    const [query, setQuery] = useState(initial?.query ?? '');
    const [mode, setMode] = useState<LibraryViewMode>(initial?.mode ?? 'date');
    const [pending, setPending] = useState(initial?.pending ?? false);
    const [limit, setLimit] = useState(initial?.limit ?? 60);
    const [category, setCategory] = useState(initial?.category ?? '');
    const [tag, setTag] = useState(initial?.tag ?? '');
    useLayoutEffect(() => {
        place.library = { query, mode, pending, limit, category, tag };
    }, [query, mode, pending, limit, category, tag]);
    const tags = useMemo(
        () => Array.from(new Set(photos.flatMap((p) => p.tags))).sort((a, b) => a.localeCompare(b, 'ja')),
        [photos],
    );
    const attention = useMemo(
        () =>
            photos.filter(
                (p) =>
                    waiting.includes(p.phase) ||
                    ['unknown', 'failed', 'unavailable', 'unidentified', 'blocked'].includes(p.phase),
            ),
        [photos],
    );
    const matches = useMemo(
        () =>
            pending
                ? attention
                : photos.filter(
                      (p) =>
                          (!tag || p.tags.includes(tag)) &&
                          (!category || category === (p.category ? categories[p.category] : '未分類')) &&
                          [p.title, ...p.tags, p.category && categories[p.category], p.result?.description]
                              .filter(Boolean)
                              .join(' ')
                              .toLowerCase()
                              .includes(query.trim().toLowerCase()),
                  ),
        [photos, pending, query, tag, category],
    );
    const readyMonths = useMemo(
        () => new Set(photos.filter(finished).map((p) => month(p.created))),
        [photos],
    );
    const displayMode = pending ? 'date' : mode;
    const groups = new Map<string, Photo[]>();
    for (const p of displayMode === 'date' ? matches.slice(0, limit) : matches) {
        const name =
            displayMode === 'date' ? month(p.created) : p.category ? categories[p.category] : '未分類';
        if (!groups.has(name)) groups.set(name, []);
        groups.get(name)!.push(p);
    }
    const selected = pending ? undefined : groups.get(category);
    const more = useRef<HTMLButtonElement>(null);
    useLayoutEffect(() => {
        if (!more.current || !window.IntersectionObserver) return;
        const observer = new IntersectionObserver(
            ([entry]) => {
                if (entry.isIntersecting) setLimit((n) => n + 60);
            },
            { rootMargin: '350px' },
        );
        observer.observe(more.current);
        return () => observer.disconnect();
    }, [limit, selected?.length, matches.length, displayMode, category, pending]);
    function reset() {
        setLimit(60);
        setCategory('');
    }
    return (
        <section>
            <div className="mb-3 flex items-center justify-between">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">図鑑</h1>
                <span className="note">{(selected ?? matches).length}枚</span>
            </div>
            <div className="mb-3">
                <ViewModeSwitcher
                    currentMode={displayMode}
                    onModeChange={(m) => {
                        setMode(m);
                        setPending(false);
                        reset();
                    }}
                />
            </div>
            {(attention.length > 0 || pending) && (
                <button
                    className="mb-1 min-h-11 text-sm font-bold text-brand-primary-dark"
                    aria-pressed={pending}
                    onClick={() => {
                        setPending(!pending);
                        setLimit(60);
                    }}
                >
                    {pending
                        ? '← 図鑑の表示に戻る'
                        : attention.length === activeCount
                          ? '結果待ちの写真 ' + activeCount + '件 →'
                          : '結果待ち・確認が必要な写真 ' + attention.length + '件 →'}
                </button>
            )}
            {!pending && (
                <>
                    <div className="relative mb-2">
                        <input
                            type="search"
                            aria-label="図鑑を検索"
                            className="lens-field min-h-11 py-2.5 pl-11 pr-4"
                            placeholder="名前で探す"
                            value={query}
                            onChange={(e) => {
                                place.map = undefined;
                                setQuery(e.target.value);
                                setLimit(60);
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
                    {tags.length > 0 && (
                        <div
                            className="scrollbar-hide -mx-4 mb-2 flex gap-2 overflow-x-auto px-4 py-1"
                            role="group"
                            aria-label="タグでフィルタ"
                        >
                            {tags.map((t) => (
                                <button
                                    key={t}
                                    className="shrink-0 rounded-full border border-brand-line bg-white px-3 py-2 text-sm font-bold aria-pressed:bg-brand-primary-dark aria-pressed:text-white"
                                    aria-pressed={tag === t}
                                    onClick={() => {
                                        place.map = undefined;
                                        setTag(t === tag ? '' : t);
                                        setLimit(60);
                                    }}
                                >
                                    #{t}
                                </button>
                            ))}
                        </div>
                    )}
                    {(query || tag || category) && (
                        <button
                            className="min-h-11 text-sm font-bold text-brand-primary-dark"
                            onClick={() => {
                                place.map = undefined;
                                setTag('');
                                setQuery('');
                                reset();
                            }}
                        >
                            条件をクリア
                        </button>
                    )}
                </>
            )}
            {!matches.length ? (
                <p className="panel">
                    {pending
                        ? '確認が必要な写真はありません。'
                        : photos.length
                          ? '条件に合う写真はありません。'
                          : 'まだ写真がありません。下の「撮る・選ぶ」から追加できます。'}
                </p>
            ) : displayMode === 'map' ? (
                <Suspense fallback={<p>地図を準備しています</p>}>
                    <MapView photos={matches} />
                </Suspense>
            ) : displayMode === 'category' && !selected ? (
                <section>
                    <div className="mb-2 mt-3 flex items-baseline justify-between">
                        <h2 className="lens-section-title">カテゴリ</h2>
                        <span className="text-xs text-brand-muted">見つけたものを種類ごとに</span>
                    </div>
                    <div className="grid grid-cols-2 items-start gap-2">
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
                <div className="space-y-5">
                    {selected ? (
                        <section>
                            <button
                                className="mb-1 min-h-11 text-sm font-bold text-brand-primary-dark"
                                onClick={reset}
                            >
                                ← カテゴリ一覧に戻る
                            </button>
                            <h2 className="lens-section-title mb-2">{category}</h2>
                            <Grid photos={selected.slice(0, limit)} />
                        </section>
                    ) : (
                        Array.from(groups, ([name, items]) => (
                            <section key={name}>
                                <div className="flex items-center justify-between gap-4">
                                    <h2 className="text-lg font-bold tracking-tight">{name}</h2>
                                    {readyMonths.has(name) && (
                                        <a
                                            className="inline-flex min-h-11 items-center text-sm font-bold text-brand-primary-dark"
                                            href={'#/magazine/' + items[0].created}
                                        >
                                            この月の号 →
                                        </a>
                                    )}
                                </div>
                                <Grid photos={items} />
                            </section>
                        ))
                    )}
                    {limit < (selected ?? matches).length && (
                        <button ref={more} className="soft" onClick={() => setLimit(limit + 60)}>
                            もっと見る
                        </button>
                    )}
                </div>
            )}
        </section>
    );
}

function PrintPhoto({ photo }: { photo: Photo }) {
    const url = usePicture(photo.id);
    return url ? <img src={url} className="h-full w-full object-cover" alt="" /> : null;
}
function PagePhoto({ photo, position }: { photo: Photo; position: number }) {
    const badges = useContext(Milestones).get(photo.id);
    return (
        <a
            href={'#/photo/' + photo.id}
            className="block break-inside-avoid overflow-hidden rounded-xl border border-brand-line bg-white"
        >
            <div className="aspect-square overflow-hidden bg-brand-sand-soft">
                <PrintPhoto photo={photo} />
            </div>
            <div className="break-words px-3 py-2.5">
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
                        {photo.result.description || photo.result.facts[0]}
                    </p>
                )}
            </div>
        </a>
    );
}

function cover(issue: Photo[], badges: Map<string, string[]>) {
    return issue.find((p) => badges.has(p.id)) ?? issue[0];
}
function Cover({ issue, current }: { issue: Photo[]; current: string }) {
    const photo = cover(issue, useContext(Milestones));
    const url = usePicture(photo.id);
    return (
        <section
            aria-label="表紙"
            className="print-exact mb-5 break-after-page break-inside-avoid overflow-hidden rounded-2xl border border-brand-line bg-white print:mb-8"
        >
            <div className="bg-brand-primary-soft p-4 print:px-6 print:pb-5 print:pt-7 text-center">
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
            <div className="p-4 print:px-6 print:pb-7 print:pt-5">
                {url && (
                    <img
                        src={url}
                        alt={photo.title || '今月の表紙'}
                        className="aspect-square w-full print:mx-auto print:max-w-md rounded-xl object-cover"
                    />
                )}
                <p className="mt-2 break-words text-center font-bold">こんげつの1まい　{photo.title}</p>
            </div>
        </section>
    );
}
export function Magazine({ photos, initial }: { photos: Photo[]; initial?: string }) {
    const badges = useContext(Milestones);
    const complete = photos.filter(finished);
    const issues = new Map<string, Photo[]>();
    for (const p of complete) {
        const name = month(p.created);
        if (!issues.has(name)) issues.set(name, []);
        issues.get(name)!.push(p);
    }
    const months = Array.from(issues.keys());
    const [choice, setChoice] = useState(place.issue ?? (initial ? month(Number(initial)) : months[0]));
    const current = choice ?? months[0];
    useLayoutEffect(() => {
        place.issue = current;
    }, [current]);
    const issue = [...(issues.get(current) ?? [])].reverse();
    const [printing, setPrinting] = useState(false);
    const [error, setError] = useState(false);
    const book = useRef<HTMLElement>(null);
    async function print() {
        setPrinting(true);
        setError(false);
        try {
            const images = Array.from(book.current!.querySelectorAll('img'));
            if (images.length !== issue.length + 1) throw new Error();
            await Promise.all(images.map((img) => img.decode()));
            if (book.current) window.print();
        } catch {
            setError(true);
        } finally {
            setPrinting(false);
        }
    }
    if (!months.length)
        return (
            <p className="panel">
                調べ終わった写真が月ごとにここに並びます。
                <a href="#/library" className="soft mt-3">
                    図鑑を見る
                </a>
            </p>
        );
    if (!issue.length)
        return (
            <section>
                <h1 className="lens-section-title mb-3">月刊図鑑</h1>
                <div className="grid grid-cols-2 gap-3">
                    {months.map((m) => {
                        const entries = [...issues.get(m)!].reverse();
                        return (
                            <button
                                className="panel"
                                key={m}
                                onClick={() => {
                                    setChoice((place.issue = m));
                                    window.scrollTo(0, 0);
                                }}
                            >
                                <div className="mb-2 aspect-square overflow-hidden rounded-xl">
                                    <Thumbnail photo={cover(entries, badges)} />
                                </div>
                                <span className="font-bold">{m}号</span>
                                <p className="note">{entries.length}件の発見</p>
                            </button>
                        );
                    })}
                </div>
            </section>
        );
    const pending = photos.filter((p) => month(p.created) === current && waiting.includes(p.phase)).length;
    const counts = new Map<string, number>();
    for (const p of issue) {
        const name = p.category ? categories[p.category] : '未分類';
        counts.set(name, (counts.get(name) ?? 0) + 1);
    }
    const awards = issue.flatMap((p) => (badges.get(p.id) ?? []).map((label) => label + '　' + p.title));
    return (
        <section ref={book} className="[overflow-wrap:anywhere]">
            <div className="mb-3 flex flex-wrap justify-between print:hidden">
                <button
                    className="min-h-11 font-bold text-brand-primary-dark"
                    onClick={() => {
                        setChoice((place.issue = ''));
                        window.scrollTo(0, 0);
                    }}
                >
                    ‹ 号の一覧へ
                </button>
                <button disabled={printing} onClick={print} className="soft">
                    印刷・PDF保存
                </button>
            </div>
            {error && (
                <p className="print:hidden" role="alert">
                    写真の読み込みを確認してからもう一度お試しください。
                </p>
            )}
            <Cover issue={issue} current={current} />
            {pending > 0 && (
                <p className="note mb-3 print:hidden">調べている写真{pending}枚は、まだ載っていません。</p>
            )}
            <div className="grid grid-cols-2 gap-2 print:gap-3">
                {issue.map((p, i) => (
                    <PagePhoto key={p.id} photo={p} position={i + 1} />
                ))}
            </div>
            <section className="panel mt-4 space-y-3 text-center print:break-before-page">
                <h2 className="lens-section-title">こんげつの まとめ</h2>
                <dl className="grid grid-cols-2 gap-2">
                    {Array.from(counts, ([name, count]) => (
                        <div key={name} className="rounded-xl bg-brand-sand-soft p-2">
                            <dt>{name}</dt>
                            <dd className="font-bold">{count}けん</dd>
                        </div>
                    ))}
                </dl>
                {awards.length > 0 && (
                    <>
                        <h3 className="font-bold">こんげつの ふしめ</h3>
                        <ul>
                            {awards.map((a, i) => (
                                <li key={i}>{a}</li>
                            ))}
                        </ul>
                    </>
                )}
                <p className="text-brand-primary-dark">
                    ずかん ぜんぶで <strong>{complete.length}けんの はっけん</strong>
                </p>
                <p>また、どんなものに出会えるかな。</p>
            </section>
        </section>
    );
}

function Question({ photo, flipped, flip }: { photo: Photo; flipped: boolean; flip: () => void }) {
    const url = usePicture(photo.id);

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
                onFlip={flip}
                flipped={flipped}
                playTts={speech.speak}
                ttsLoading={speech.loading}
                ttsError={!!speech.error}
            />
            {flipped && speech.feedback}
        </>
    );
}

function draw(photos: Photo[], previous?: Photo) {
    const pool = [...photos];
    for (let i = pool.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    if (pool.length > 1 && pool[0].id === previous?.id) [pool[0], pool[1]] = [pool[1], pool[0]];
    return pool.slice(0, 5);
}
export function Quiz({ photos }: { photos: Photo[] }) {
    const [index, setIndex] = useState(0);

    const eligible = useMemo(() => photos.filter(canQuiz), [photos]);
    const [filter, setFilter] = useState('');
    const options = Array.from(new Set(eligible.map((p) => p.category).filter((id) => id !== null)));
    const [flipped, setFlipped] = useState(false);
    const [round, setRound] = useState(() => draw(eligible));
    // Keep the draw stable while using the latest saved answer, even when a
    // correction finishes just after entering the quiz.
    const questions = round.flatMap((q) => {
        const saved = eligible.find((p) => p.id === q.id && (!filter || p.category === filter));
        return saved ? [saved] : [];
    });
    function start(id: string) {
        setFilter(id);
        setRound(draw(id ? eligible.filter((p) => p.category === id) : eligible, round[0]));
        setIndex(0);
        setFlipped(false);
        window.scrollTo(0, 0);
    }
    const current = questions[index];
    return (
        <section className="[overflow-wrap:anywhere]">
            <div className="mb-3 flex items-end justify-between gap-4">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">発見クイズ</h1>
                {current && (
                    <span className="shrink-0 rounded-full bg-brand-primary-soft px-3 py-1.5 text-sm font-bold tabular-nums text-brand-primary-dark">
                        {index + 1} / {questions.length}
                    </span>
                )}
            </div>
            {options.length > 0 && (
                <div
                    className="scrollbar-hide mb-2 flex gap-2 overflow-x-auto pb-1"
                    role="group"
                    aria-label="カテゴリで選ぶ"
                >
                    {[null, ...options].map((id) => (
                        <button
                            key={id ?? 'all'}
                            aria-pressed={id === (filter || null)}
                            onClick={() => {
                                start(id ?? '');
                            }}
                            className="shrink-0 rounded-full border border-brand-line bg-white px-4 py-2 text-sm font-bold aria-pressed:bg-brand-primary-dark aria-pressed:text-white"
                        >
                            {id ? categories[id] : 'すべて'}
                        </button>
                    ))}
                </div>
            )}
            {!questions.length ? (
                <p>
                    今は出題できる写真がありません。
                    {eligible.length > 0 && (
                        <button className="soft" onClick={() => start('')}>
                            もう一度遊ぶ
                        </button>
                    )}
                </p>
            ) : current ? (
                <Question key={current.id} photo={current} flipped={flipped} flip={() => setFlipped(true)} />
            ) : (
                <div className="panel flex flex-col items-center gap-3 py-8 text-center">
                    <span className="text-5xl" aria-hidden="true">
                        🎉
                    </span>
                    <h2 className="text-2xl font-bold">また見返そう</h2>
                    <p>{questions.length}枚の写真を見返しました。</p>
                    <button className="soft" onClick={() => start(filter)}>
                        もう一度遊ぶ
                    </button>
                </div>
            )}
            <div className="mt-4 flex flex-col items-center gap-1">
                {current && flipped && (
                    <button
                        className="min-h-11 rounded-full bg-brand-primary px-6 py-2.5 text-sm font-bold text-white shadow-sm"
                        onClick={() => {
                            setIndex(index + 1);
                            setFlipped(false);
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

import { useEffect, useState } from 'react';
import { canQuiz, type Photo, waiting } from './db';
import { EmptyState } from '@/Components/ui/EmptyState';
import { Thumbnail, date, Grid, month } from './ui';

function CameraIcon() {
    return (
        <svg
            className="h-8 w-8"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
            <circle cx="12" cy="13" r="4" />
        </svg>
    );
}

// iOS exposes standalone mode after installation, but no pre-install event in Safari.
function SafariTransfer({ empty }: { empty: boolean }) {
    const key = 'lensclip-standalone-opened';
    const [firstVisit] = useState(() => {
        if (!('standalone' in navigator && navigator.standalone === true)) return false;
        try {
            return !localStorage.getItem(key);
        } catch {
            return false;
        }
    });
    useEffect(() => {
        if (!firstVisit) return;
        try {
            localStorage.setItem(key, '1');
        } catch {
            // An optional hint must not prevent access to the collection.
        }
    }, [firstVisit]);

    if (!empty || !firstVisit) return null;
    return (
        <details className="space-y-2">
            <summary className="min-h-11 cursor-pointer py-2 font-bold text-brand-primary-dark">
                Safariの図鑑を引き継ぐには
            </summary>
            <p>
                SafariでLensClipを開き、「設定」→「バックアップと機種変更」で写真と記録をファイルに保存します。
            </p>
            <p>この画面に戻ったら、復元画面で「ファイルから復元」を押し、保存したファイルを選びます。</p>
            <a
                href="#/settings/backup"
                className="inline-block py-2 font-bold text-brand-primary-dark underline"
            >
                復元画面を開く
            </a>
        </details>
    );
}

export default function Home({ photos, pick }: { photos: Photo[]; pick: () => void }) {
    const today = date(Date.now());
    const stats = {
        total: photos.length,
        processing: photos.filter((p) => waiting.includes(p.phase)).length,
        today: photos.filter((p) => date(p.created) === today).length,
    };
    const lookback = photos.find((p) => Date.now() - p.created >= 7 * 86400000);
    const latest = photos.length ? month(photos[0].created) : '';
    const issue = photos.filter((p) => month(p.created) === latest);

    const discoveries = photos.slice(0, 3);
    const quizAvailable = photos.some(canQuiz);
    const magazine = issue.length ? { label: latest, count: issue.length } : null;
    return (
        <>
            <section className="mb-8">
                <h1 className="text-3xl font-bold tracking-[-0.04em] text-brand-ink">図鑑</h1>
                <p className="mt-2 text-sm leading-relaxed text-brand-muted">
                    集めた写真が、自分だけの図鑑になります。
                </p>
            </section>

            <section className="lens-surface mb-5 overflow-hidden" aria-label="発見の記録数">
                <div className="grid grid-cols-[1.32fr_0.75fr_1fr] min-[370px]:grid-cols-[1.45fr_1fr_1fr] divide-x divide-brand-line">
                    <div className="px-2 py-4 min-[360px]:px-4">
                        <p className="text-xs font-semibold text-brand-muted">これまでの発見</p>
                        <div className="mt-1 flex items-baseline gap-1.5">
                            <span className="tabular-nums text-4xl font-bold tracking-tight text-brand-ink">
                                {stats.total}
                            </span>
                            <span className="text-sm font-bold text-brand-muted">件</span>
                        </div>
                    </div>
                    <div className="flex flex-col justify-center px-1 py-4 text-center">
                        <span className="tabular-nums text-2xl font-bold text-brand-primary-dark">
                            {stats.today}
                        </span>
                        <span className="mt-1 text-xs font-semibold text-brand-muted">今日</span>
                    </div>
                    <div
                        className={`flex flex-col justify-center px-1 py-4 text-center ${stats.processing > 0 ? 'bg-brand-cream-soft' : ''}`}
                    >
                        <span
                            className={`tabular-nums text-2xl font-bold ${stats.processing > 0 ? 'text-amber-700' : 'text-brand-muted'}`}
                        >
                            {stats.processing}
                        </span>
                        <span className="mt-1 text-xs font-semibold text-brand-muted">調べている写真</span>
                    </div>
                </div>
            </section>

            <button
                type="button"
                onClick={() => pick()}
                aria-label="写真を撮る・選ぶ"
                className="group mb-10 flex w-full items-center gap-2 min-[360px]:gap-4 overflow-hidden rounded-2xl bg-brand-primary p-4 text-left text-white shadow-lg shadow-brand-primary/15 transition hover:bg-brand-primary-dark active:scale-[0.99]"
            >
                <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/15 transition group-hover:bg-white/20">
                    <CameraIcon />
                </span>
                <span className="min-w-0 flex-1">
                    <span className="block text-lg font-bold">写真を撮る・選ぶ</span>
                    <span className="mt-0.5 block text-xs text-white/90 min-[375px]:text-sm">
                        アルバムの写真も選べます
                    </span>
                </span>
                <svg
                    className="h-5 w-5 shrink-0 opacity-75 transition group-hover:translate-x-0.5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                >
                    <path d="m9 18 6-6-6-6" />
                </svg>
            </button>

            <SafariTransfer empty={photos.length === 0} />
            {discoveries.length > 0 ? (
                <section>
                    <div className="mb-4 flex items-end justify-between gap-4">
                        <div>
                            <h2 className="lens-section-title">最近の発見</h2>
                        </div>
                        <a
                            href="#/library"
                            className="text-sm font-bold text-brand-primary-dark hover:text-brand-primary"
                        >
                            図鑑を見る
                        </a>
                    </div>
                    <Grid photos={discoveries} compact />
                </section>
            ) : stats.total === 0 ? (
                <EmptyState
                    icon="⌕"
                    message={
                        <>
                            気になるものを、最初の1枚に。
                            <br />
                            写真から名前や特徴を調べられます。
                        </>
                    }
                />
            ) : null}

            {lookback && (
                <section className="mt-10">
                    <div className="mb-4">
                        <h2 className="lens-section-title">あのときの発見</h2>
                    </div>
                    <a
                        href={'#/photo/' + lookback.id}
                        className="group flex items-center gap-4 overflow-hidden rounded-2xl border border-brand-line bg-white p-3 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-sand/80 hover:shadow-surface active:scale-[0.99]"
                    >
                        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-brand-sand-soft">
                            <Thumbnail photo={lookback} />
                        </div>
                        <div className="min-w-0 flex-1">
                            <span className="inline-flex rounded-full bg-brand-primary-soft px-2.5 py-1 text-[11px] font-bold text-brand-primary-dark">
                                {Math.floor((Date.now() - lookback.created) / 86400000)}日前の発見
                            </span>
                            <p className="mt-1.5 truncate text-lg font-bold text-brand-ink">
                                {lookback.title || '選んだ写真'}
                            </p>
                            {lookback.created && (
                                <p className="mt-0.5 text-xs text-brand-muted">
                                    {new Date(lookback.created).toLocaleDateString('ja-JP', {
                                        year: 'numeric',
                                        month: 'long',
                                        day: 'numeric',
                                    })}
                                </p>
                            )}
                        </div>
                        <svg
                            className="h-5 w-5 shrink-0 text-brand-muted opacity-75 transition group-hover:translate-x-0.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <path d="m9 18 6-6-6-6" />
                        </svg>
                    </a>
                </section>
            )}

            {quizAvailable && (
                <section className="mt-10">
                    <div className="mb-4">
                        <h2 className="lens-section-title">発見クイズ</h2>
                    </div>
                    <a
                        href="#/quiz"
                        className="group flex items-center gap-4 overflow-hidden rounded-2xl border border-brand-line bg-white p-3 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-sand/80 hover:shadow-surface active:scale-[0.99]"
                    >
                        <span
                            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-brand-primary-soft text-4xl"
                            aria-hidden="true"
                        >
                            🧠
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-lg font-bold text-brand-ink">これ、なんだっけ？</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-brand-muted">
                                見つけた写真で、名前を思い出してみよう。
                            </p>
                        </div>
                        <svg
                            className="h-5 w-5 shrink-0 text-brand-muted opacity-75 transition group-hover:translate-x-0.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <path d="m9 18 6-6-6-6" />
                        </svg>
                    </a>
                </section>
            )}

            {magazine && (
                <section className="mt-10">
                    <div className="mb-4">
                        <h2 className="lens-section-title">月刊図鑑</h2>
                    </div>
                    <a
                        href="#/magazine"
                        className="group flex items-center gap-4 overflow-hidden rounded-2xl border border-brand-line bg-white p-3 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-brand-sand/80 hover:shadow-surface active:scale-[0.99]"
                    >
                        <span
                            className="flex h-20 w-20 shrink-0 items-center justify-center rounded-xl bg-brand-cream-soft text-4xl"
                            aria-hidden="true"
                        >
                            📖
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-lg font-bold text-brand-ink">{magazine.label}号</p>
                            <p className="mt-0.5 text-xs leading-relaxed text-brand-muted">
                                {magazine.count}件の発見を、一冊に。印刷して楽しむこともできます。
                            </p>
                        </div>
                        <svg
                            className="h-5 w-5 shrink-0 text-brand-muted opacity-75 transition group-hover:translate-x-0.5"
                            viewBox="0 0 24 24"
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="2"
                            aria-hidden="true"
                        >
                            <path d="m9 18 6-6-6-6" />
                        </svg>
                    </a>
                </section>
            )}
        </>
    );
}

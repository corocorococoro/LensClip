import { LegalLinks } from './Legal';
import { useEffect, useState } from 'react';
import { finished, waiting, canQuiz, type Photo } from './db';
import { Thumbnail, date, Grid, month } from './ui';

function CameraIcon() {
    return (
        <svg
            className="h-7 w-7 shrink-0"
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

function Chevron() {
    return (
        <svg
            className="h-5 w-5 shrink-0 text-brand-primary-dark"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            aria-hidden="true"
        >
            <path d="m9 18 6-6-6-6" />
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
        <details className="mt-3 space-y-2">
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

function memory(ready: Photo[]) {
    const today = new Date();
    const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
    const past = ready.filter((p) => day(today) - day(new Date(p.created)) >= 14);
    const near = (months: number) => {
        const target = new Date(today.getFullYear(), today.getMonth() - months, 1);
        target.setDate(
            Math.min(today.getDate(), new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()),
        );
        return past.find((p) => Math.abs(day(new Date(p.created)) - day(target)) <= 3);
    };
    const season = (d: Date) => Math.floor(((d.getMonth() + 1) % 12) / 3);
    const last = ready.find((p) => p.gps);
    const choices: [string, Photo | undefined][] = [
        ['1年前の今ごろ', near(12)],
        ['1か月前の発見', near(1)],
        ['同じ季節の発見', past.find((p) => season(new Date(p.created)) === season(today))],
        [
            'この場所の近くの発見',
            past.find(
                (p) =>
                    p.gps &&
                    last?.gps &&
                    p.id !== last.id &&
                    Math.abs(p.gps.longitude - last.gps.longitude) <= 0.005 &&
                    Math.abs(p.gps.latitude - last.gps.latitude) <= 0.005,
            ),
        ],
        ['最初の発見', past.at(-1)],
    ];
    return choices.find(([, photo]) => photo) ?? [];
}
export default function Home({
    capture,
    photos,
    pick,
    activeCount,
}: {
    photos: Photo[];
    capture?: () => void;
    pick: () => void;
    activeCount: number;
}) {
    const today = date(Date.now());
    const stats = {
        total: photos.length,
        today: photos.filter((p) => date(p.created) === today).length,
    };

    const ready = photos.filter(finished);
    const [memoryLabel, lookback] = memory(ready);
    const latest = ready.length ? month(ready[0].created) : '';
    const issue = ready.filter((p) => month(p.created) === latest);

    const discoveries = [
        ...photos.filter((p) => waiting.includes(p.phase)),
        ...photos.filter((p) => !waiting.includes(p.phase)),
    ].slice(0, 3);
    const quizAvailable = photos.some(canQuiz);
    const magazine = issue.length ? { label: latest, count: issue.length } : null;
    return (
        <>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <h1 className="text-3xl font-bold tracking-[-0.04em]">図鑑</h1>
                {stats.total > 0 && (
                    <div className="flex flex-wrap gap-x-3 text-sm tabular-nums text-brand-muted">
                        <span>これまでの発見 {stats.total}件</span>
                        <span>今日 {stats.today}件</span>
                    </div>
                )}
            </div>
            {stats.total === 0 && (
                <p className="note mb-4">
                    気になるものを、最初の1枚に。
                    <br />
                    写真から名前や特徴を調べられます。
                </p>
            )}
            <button
                type="button"
                onClick={pick}
                aria-label="写真を撮る・選ぶ"
                className="flex min-h-14 w-full items-center justify-center gap-3 rounded-xl bg-brand-primary px-4 py-3 text-left text-white transition hover:bg-brand-primary-dark active:scale-[0.99]"
            >
                <CameraIcon />
                <span>
                    <span className="block text-lg font-bold">写真を撮る・選ぶ</span>
                    {stats.total === 0 && <span className="block text-sm">アルバムの写真も選べます</span>}
                </span>
            </button>
            {capture && (
                <button
                    className="min-h-11 w-full text-sm font-bold text-brand-primary-dark"
                    onClick={capture}
                >
                    現在地を付けて撮る
                </button>
            )}
            <SafariTransfer empty={photos.length === 0} />
            {!photos.length && <LegalLinks />}
            {discoveries.length > 0 && (
                <section className="mt-4">
                    <div className="flex flex-wrap items-center justify-between gap-x-2">
                        <h2 className="lens-section-title">最近の発見</h2>
                        {activeCount > 0 && (
                            <span className="text-xs text-brand-muted">結果待ち {activeCount}件</span>
                        )}
                        <a
                            href="#/library"
                            className="inline-flex min-h-11 items-center text-sm font-bold text-brand-primary-dark hover:text-brand-primary"
                        >
                            図鑑を見る
                        </a>
                    </div>
                    <Grid photos={discoveries} compact />
                </section>
            )}

            {lookback && (
                <section className="mt-6">
                    <h2 className="lens-section-title mb-2">あのときの発見</h2>
                    <a
                        href={'#/photo/' + lookback.id}
                        className="group flex items-center gap-3 rounded-xl transition hover:bg-brand-primary-soft active:scale-[0.99]"
                    >
                        <div className="h-20 w-20 shrink-0 overflow-hidden rounded-xl bg-brand-sand-soft">
                            <Thumbnail photo={lookback} />
                        </div>
                        <div className="min-w-0 flex-1">
                            <span className="inline-flex text-xs font-bold text-brand-primary-dark">
                                {memoryLabel}
                            </span>
                            <p className="mt-0.5 truncate text-lg font-bold text-brand-ink">
                                {lookback.title || '選んだ写真'}
                            </p>
                            {lookback.created && (
                                <p className="mt-0.5 text-xs text-brand-muted">{date(lookback.created)}</p>
                            )}
                        </div>
                        <Chevron />
                    </a>
                </section>
            )}

            {magazine && (
                <div className="mt-6 divide-y divide-brand-line border-y border-brand-line">
                    {quizAvailable && (
                        <a href="#/quiz" className="flex items-center justify-between gap-3 py-3">
                            <div>
                                <h2 className="font-bold">発見クイズ</h2>
                                <p className="note">見つけた写真で、名前を思い出してみよう。</p>
                            </div>
                            <Chevron />
                        </a>
                    )}
                    <a href="#/magazine" className="flex items-center justify-between gap-3 py-3">
                        <div>
                            <h2 className="font-bold">月刊図鑑　{magazine.label}号</h2>
                            <p className="note text-balance">
                                {magazine.count}件の発見をまとめて印刷できます。
                            </p>
                        </div>
                        <Chevron />
                    </a>
                </div>
            )}
        </>
    );
}

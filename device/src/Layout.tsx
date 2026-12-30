import BrandMark from '@/Components/BrandMark';
import type { ReactNode } from 'react';

function HomeIcon({ className = '' }: { className?: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1V10Z" />
        </svg>
    );
}

function CollectionIcon({ className = '' }: { className?: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <rect x="4" y="3" width="16" height="18" rx="2" />
            <path d="M8 7h8M8 11h5M8 15h7" />
        </svg>
    );
}

function CameraIcon({ className = '' }: { className?: string }) {
    return (
        <svg
            className={className}
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
        >
            <path d="M4 7h3l2-3h6l2 3h3a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Z" />
            <circle cx="12" cy="13" r="4" />
        </svg>
    );
}

export default function Layout({
    children,
    page,
    pick,
    activeCount,
}: {
    children: ReactNode;
    page: string;
    pick: () => void;
    activeCount: number;
}) {
    const isHome = page === '';
    const isLibrary = page === 'library' || page === 'photo';
    return (
        <div className="device-layout min-h-screen bg-brand-canvas text-brand-ink print:bg-white print:pb-0">
            <a
                href="#main-content"
                onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('main-content')?.focus();
                }}
                className="sr-only z-[100] rounded-lg bg-white px-4 py-2 font-bold text-brand-primary-dark focus:not-sr-only focus:fixed focus:left-4 focus:top-[var(--safe-top)] print:hidden"
            >
                本文へ移動
            </a>
            <header className="safe-area-top sticky top-0 z-40 shrink-0 border-b border-brand-line/80 bg-white print:hidden">
                <div className="flex h-[var(--header-height)] items-center justify-between px-4">
                    <a
                        href="#/"
                        className="flex min-h-11 items-center gap-2 rounded-lg"
                        aria-label="LensClip ホーム"
                    >
                        <BrandMark className="h-8 w-8" compact />
                        <span className="text-lg font-bold tracking-[-0.025em] text-brand-ink">LensClip</span>
                    </a>

                    <a
                        href="#/settings"
                        className="-mr-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg px-2 text-sm font-bold text-brand-primary-dark hover:bg-brand-primary-soft"
                        aria-label="設定"
                    >
                        <svg
                            aria-hidden="true"
                            width="17"
                            height="17"
                            viewBox="0 0 24 24"
                            stroke="currentColor"
                            strokeWidth="2"
                            fill="none"
                        >
                            <path d="M3 7h5m4 0h9M3 17h10m4 0h4" />
                            <circle cx="10" cy="7" r="2.5" />
                            <circle cx="15" cy="17" r="2.5" />
                        </svg>
                        設定
                    </a>
                </div>
            </header>
            <main tabIndex={-1} id="main-content" className={page === 'photo' ? 'px-4 pt-2' : 'px-4 pt-3'}>
                {children}
            </main>
            <nav
                className="device-footer safe-area-bottom fixed inset-x-0 bottom-0 z-50 border-t border-brand-line bg-white print:hidden"
                aria-label="メインナビゲーション"
            >
                <div className="grid grid-cols-3 items-end px-5 pb-1 pt-2">
                    <a
                        href="#/"
                        aria-current={isHome ? 'page' : undefined}
                        className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition active:scale-95 ${isHome ? 'text-brand-primary-dark' : 'text-brand-muted hover:text-brand-ink'}`}
                    >
                        <HomeIcon className="h-5 w-5" />
                        ホーム
                    </a>

                    <div className="flex flex-col items-center -mt-7">
                        <button
                            type="button"
                            onClick={pick}
                            aria-label="写真を撮る・選ぶ"
                            className="flex h-16 w-16 items-center justify-center rounded-full border-[5px] border-brand-canvas bg-brand-primary text-white shadow-sm transition hover:bg-brand-primary-dark active:scale-95"
                        >
                            <CameraIcon className="h-7 w-7" />
                        </button>
                        <span className="mt-0.5 text-[11px] font-bold text-brand-primary-dark">
                            撮る・選ぶ
                        </span>
                    </div>

                    <a
                        href="#/library"
                        aria-current={isLibrary ? 'page' : undefined}
                        className={`flex min-h-12 flex-col items-center justify-center gap-0.5 rounded-xl text-[11px] font-semibold transition active:scale-95 ${isLibrary ? 'text-brand-primary-dark' : 'text-brand-muted hover:text-brand-ink'}`}
                    >
                        <span className="relative">
                            <CollectionIcon className="h-5 w-5" />
                            {activeCount > 0 && (
                                <span
                                    className="absolute -right-4 -top-1 rounded-full bg-brand-primary px-1.5 text-[10px] text-white"
                                    aria-label={`分析待ち・処理中の写真 ${activeCount}枚`}
                                >
                                    {activeCount}
                                </span>
                            )}
                        </span>
                        図鑑
                    </a>
                </div>
            </nav>
        </div>
    );
}

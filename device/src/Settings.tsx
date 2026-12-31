import { forgetPlaces } from './navigation';
import { LegalLinks } from './Legal';
import { useRef, useState } from 'react';
import { clearAll, setPreference, waiting, type Photo, type Settings as Preferences } from './db';

const paths = {
    pin: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
    backup: 'M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4M12 3v12m-5-5 5 5 5-5',
    data: 'M12 2 4 5v6q0 7 8 11 8-4 8-11V5l-8-3ZM9 12l2 2 4-5',
    remove: 'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    next: 'm9 6 6 6-6 6',
};

function Icon({ name }: { name: keyof typeof paths }) {
    return (
        <svg
            width="21"
            height="21"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            className="shrink-0"
        >
            <path d={paths[name]} />
        </svg>
    );
}

type Props = {
    onClear: () => void;
    options: Preferences;
    photos: Photo[];
    saving: boolean;
    ai: boolean;
    section?: string;
};

export default function Settings({ options, photos, saving, ai, section, onClear }: Props) {
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState('');
    const [error, setError] = useState('');
    const dialog = useRef<HTMLDialogElement>(null);
    const zip = useRef<HTMLInputElement>(null);
    const count = photos.length;
    const backup = section === 'backup';
    const data = section === 'data';

    async function run(progress: string, failure: string, job: () => Promise<string>) {
        if (busy) return;
        setBusy(true);
        setError('');
        setMessage(progress);
        try {
            setMessage(await job());
        } catch (e) {
            setMessage('');
            setError(
                e instanceof Error && e.name === 'QuotaExceededError'
                    ? '空き容量が足りません。端末の空きを増やしてから、もう一度お試しください。'
                    : failure,
            );
        } finally {
            setBusy(false);
        }
    }

    const feedback = (
        <>
            {message && (
                <p className="rounded-xl bg-brand-primary-soft p-3 text-sm leading-relaxed" role="status">
                    {message}
                </p>
            )}
            {error && (
                <p className="rounded-xl bg-brand-coral-soft p-3 text-sm leading-relaxed" role="alert">
                    {error}
                </p>
            )}
        </>
    );

    return (
        <div className="space-y-3">
            {(backup || data) && (
                <a
                    href="#/settings"
                    className="inline-flex min-h-11 items-center font-bold text-brand-primary-dark"
                >
                    ‹ 設定に戻る
                </a>
            )}
            <h1 className="text-2xl font-bold tracking-tight">
                {backup ? 'バックアップと機種変更' : data ? '写真とデータの扱い' : '設定'}
            </h1>
            {backup ? (
                <>
                    <section className="panel space-y-3">
                        {count > 0 && (
                            <>
                                <p>図鑑の写真{count}枚と記録を1つのファイルにまとめます。</p>
                                <p className="note">
                                    {photos.some((p) => p.gps) && '撮影場所も含まれます。'}
                                    ファイルは暗号化されません。安全な場所に保存してください。
                                </p>
                                {photos.some((p) => waiting.includes(p.phase)) && (
                                    <p className="note">
                                        まだ調べている写真があります。結果も保存するには、終わるまでお待ちください。
                                    </p>
                                )}
                                <button
                                    className="action w-full"
                                    disabled={busy || saving}
                                    onClick={() =>
                                        run(
                                            'バックアップを作成しています…',
                                            'ファイルを作成できませんでした。写真の保存が終わってから、もう一度お試しください。',
                                            async () => {
                                                const { downloadBackup, BackupLimit } =
                                                    await import('./backup');
                                                try {
                                                    const file = await downloadBackup();
                                                    return (
                                                        '保存先に「' +
                                                        file +
                                                        '」があることを確認してください。'
                                                    );
                                                } catch (e) {
                                                    if (e instanceof BackupLimit) {
                                                        setError(
                                                            '写真が上限を超えたため、ファイルを作成できませんでした。上限は合計1GB、1万枚です。',
                                                        );
                                                        return '';
                                                    }
                                                    throw e;
                                                }
                                            },
                                        )
                                    }
                                >
                                    写真と記録をファイルに保存
                                </button>
                                <hr className="border-brand-line" />
                            </>
                        )}
                        <p className="note">
                            {count
                                ? '今ある記録は上書きしません。'
                                : 'LensClipで保存したファイルを選んでください。'}
                        </p>
                        <button
                            className={count ? 'soft w-full' : 'action w-full'}
                            disabled={busy || saving}
                            onClick={() => zip.current?.click()}
                        >
                            ファイルから復元
                        </button>
                        <input
                            ref={zip}
                            type="file"
                            accept=".zip"
                            hidden
                            onChange={(e) => {
                                const file = e.currentTarget.files?.[0];
                                e.currentTarget.value = '';
                                if (file)
                                    void run(
                                        '復元しています…',
                                        '復元できませんでした。LensClipで作成したバックアップを選んでください。',
                                        async () => {
                                            const added = await (await import('./backup')).restore(file);
                                            return added
                                                ? '写真と記録を' + added + '件追加しました。'
                                                : '追加する記録はありませんでした。';
                                        },
                                    );
                            }}
                        />
                        {feedback}
                    </section>
                    <details className="panel space-y-3">
                        <summary className="cursor-pointer font-bold">機種変更の手順</summary>
                        <ol className="list-decimal space-y-3 pl-5 leading-relaxed">
                            <li>今のスマホで「写真と記録をファイルに保存」を押します。</li>
                            <li>保存したZIPファイルを新しいスマホに移します。</li>
                            <li>新しいスマホで「ファイルから復元」を押し、ZIPファイルを選びます。</li>
                            <li>古いスマホのデータを消す前に、新しいスマホで写真と記録を確認します。</li>
                        </ol>
                        <p className="note">
                            新しいスマホに同じ記録がある場合は、そちらの内容を残します。設定は引き継ぎません。復元した写真は自動で送信しません。
                        </p>
                    </details>
                </>
            ) : data ? (
                <section className="panel space-y-4 leading-relaxed">
                    <section className="space-y-2" aria-labelledby="storage-title">
                        <h2 id="storage-title" className="lens-section-title">
                            図鑑の保存先
                        </h2>
                        <p>写真と記録はこの端末に保存されます。ほかの端末には同期されません。</p>
                        <p>大切な記録は、定期的にバックアップしてください。</p>
                        <a
                            className="inline-block py-2 font-bold text-brand-primary-dark underline"
                            href="#/settings/backup"
                        >
                            バックアップと機種変更
                        </a>
                    </section>
                    <div className="space-y-2">
                        <h2 className="lens-section-title">撮影場所</h2>
                        <p>
                            オンにすると、追加する写真に記録された撮影場所を保存します。ホームで「現在地を付けて撮る」を選ぶと、写真に場所がないときは現在地を使います。オフにしても、すでに記録した場所は残ります。
                        </p>
                        <p>
                            地図を表示すると、OpenStreetMapから周辺の地図を取得します。「Google
                            マップでひらく」を押すと、撮影場所をGoogleに送ります。
                        </p>
                        <p>場所を消すには、写真の「…」から「記録を編集」を開きます。</p>
                    </div>
                    {ai && (
                        <div className="space-y-2">
                            <h2 className="lens-section-title">Geminiに送るもの</h2>
                            <p>
                                初回の同意後、新しく追加した写真を縮小し、Cloudflare経由でGoogleのGeminiに送ります。写真に記録された撮影場所やファイル名は送りません。
                            </p>
                            <p>
                                圏外で追加した写真は、次にオンラインでアプリを開いたときに送ります。送信前なら写真の画面で取り消せます。
                            </p>
                            <p>訂正した名前で説明を更新するときは、写真と入力した名前を送ります。</p>
                            <p>
                                英語の発音を聞くときは、音声が保存されていない英語名だけをGeminiに送ります。
                            </p>
                        </div>
                    )}
                </section>
            ) : (
                <>
                    <section className="divide-y divide-brand-line rounded-xl border border-brand-line bg-white px-4">
                        <label className="setting-row cursor-pointer">
                            <Icon name="pin" />
                            <span className="grow text-brand-ink">撮影場所を保存</span>
                            <input
                                type="checkbox"
                                role="switch"
                                className="peer sr-only"
                                checked={options.gps}
                                disabled={busy}
                                onChange={(e) => {
                                    const gps = e.currentTarget.checked;
                                    void run(
                                        '',
                                        '撮影場所の設定を保存できませんでした。もう一度お試しください。',
                                        async () => {
                                            await setPreference({ gps });
                                            return '';
                                        },
                                    );
                                }}
                            />
                            <span
                                aria-hidden="true"
                                className="h-7 w-12 shrink-0 rounded-full bg-brand-muted p-1 transition-colors peer-checked:bg-brand-primary-dark peer-checked:[&>span]:translate-x-5 peer-focus-visible:ring-2 peer-focus-visible:ring-brand-primary peer-focus-visible:ring-offset-2"
                            >
                                <span className="block h-5 w-5 rounded-full bg-white shadow-sm transition-transform" />
                            </span>
                        </label>
                        <a href="#/settings/backup" className="setting-row">
                            <Icon name="backup" />
                            <span className="grow text-brand-ink">バックアップと機種変更</span>
                            <Icon name="next" />
                        </a>
                        <a href="#/settings/data" className="setting-row">
                            <Icon name="data" />
                            <span className="grow text-brand-ink">写真とデータの扱い</span>
                            <Icon name="next" />
                        </a>
                    </section>
                    <button
                        className="setting-row w-full rounded-xl border border-brand-line bg-white px-4 !text-red-700"
                        disabled={busy || saving}
                        onClick={() => dialog.current?.showModal()}
                    >
                        <Icon name="remove" />
                        <span className="grow text-left">この図鑑を削除</span>
                        <Icon name="next" />
                    </button>
                    {feedback}
                    <LegalLinks />
                    <p className="select-text pt-2 text-center text-xs tabular-nums text-brand-muted">
                        バージョン {import.meta.env.VITE_APP_VERSION}
                    </p>
                    <dialog
                        ref={dialog}
                        aria-labelledby="clear-title"
                        className="device-dialog max-w-sm space-y-4 rounded-2xl bg-white p-4 text-brand-ink shadow-lift backdrop:bg-black/40"
                    >
                        <h2 id="clear-title" className="lens-section-title">
                            図鑑を削除しますか？
                        </h2>
                        <p>
                            このブラウザのLensClipから写真{count}枚と記録、設定を削除します。取り消せません。
                        </p>
                        <p className="note">写真アプリや保存済みのバックアップには影響しません。</p>
                        <div className="flex flex-wrap gap-3">
                            <button className="soft grow" onClick={() => dialog.current?.close()}>
                                キャンセル
                            </button>
                            <button
                                className="action grow bg-red-700"
                                disabled={busy || saving}
                                onClick={() => {
                                    dialog.current?.close();
                                    void run(
                                        '図鑑を削除しています…',
                                        '図鑑を削除できませんでした。画面を開き直してください。',
                                        async () => {
                                            await clearAll();
                                            forgetPlaces();
                                            onClear();
                                            return 'このブラウザの図鑑と設定を削除しました。';
                                        },
                                    );
                                }}
                            >
                                削除する
                            </button>
                        </div>
                    </dialog>
                </>
            )}
        </div>
    );
}

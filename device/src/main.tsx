import { Component, useMemo, useEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { useLiveQuery } from 'dexie-react-hooks';
import '../../resources/css/app.css';
import './device.css';
import { addPhoto, consentVersion, db, prefs, waiting } from './db';
import { useAnalysis } from './Analysis';
import { Milestones, milestones } from './ui';
import Layout from './Layout';
import Home from './Home';
import { Library, Magazine, Quiz } from './Collection';
import Detail from './Detail';
import Settings from './Settings';

class StorageBoundary extends Component<{ children: ReactNode }> {
    state = { failed: false };
    static getDerivedStateFromError() {
        return { failed: true };
    }
    render() {
        return this.state.failed ? (
            <div role="alert" className="device-start">
                <div className="panel">
                    図鑑を開けませんでした。ブラウザの保存設定と空き容量を確認してください。サイトデータの削除は避けてください。
                    <button className="soft" onClick={() => location.reload()}>
                        再読み込み
                    </button>
                </div>
            </div>
        ) : (
            this.props.children
        );
    }
}

function App() {
    const [hash, setHash] = useState(location.hash);
    const [page, id] = hash.slice(2).split('/');
    const [online, setOnline] = useState(navigator.onLine);
    const [error, setError] = useState('');
    const [saving, setSaving] = useState(0);

    const sequence = useRef(Promise.resolve());
    const photos = useLiveQuery(() => db.photos.orderBy('created').reverse().toArray(), []);
    const badges = useMemo(() => milestones(photos ?? []), [photos]);
    const options = useLiveQuery(prefs, []);
    const analysis = useAnalysis(options?.consentVersion === consentVersion, setError);
    useEffect(() => {
        function navigate() {
            setHash(location.hash);
            window.scrollTo(0, 0);
        }
        function connection() {
            setOnline(navigator.onLine);
        }
        window.addEventListener('hashchange', navigate);
        window.addEventListener('online', connection);
        window.addEventListener('offline', connection);
        return () => {
            window.removeEventListener('hashchange', navigate);
            window.removeEventListener('online', connection);
            window.removeEventListener('offline', connection);
        };
    }, []);
    useEffect(() => {
        if (!saving) return;
        const beforeLeave = (event: BeforeUnloadEvent) => {
            event.preventDefault();
            event.returnValue = true;
        };
        window.addEventListener('beforeunload', beforeLeave);
        return () => window.removeEventListener('beforeunload', beforeLeave);
    }, [saving]);
    if (!photos || !options || analysis.mode === 'checking')
        return (
            <p role="status" className="device-start">
                図鑑を開いています…
            </p>
        );
    const { pick, input } = analysis;
    const activeCount = photos.filter((p) => waiting.includes(p.phase)).length;
    const photo = photos.find((p) => p.id === id);

    function save(files: File[]) {
        if (!files.length) return;
        const origin = location.hash;
        const permission = analysis.selection.current;
        analysis.selection.current = Promise.resolve(false);
        setSaving((n) => n + files.length);
        sequence.current = sequence.current.then(async () => {
            const analyze = await permission;
            for (const file of files) {
                try {
                    const created = await addPhoto(file, analyze);
                    if (analysis.mode === 'unknown')
                        setError('写真は図鑑に保存しました。接続を確認できなかったため、送信していません。');
                    if (location.hash === origin && page !== 'library') {
                        location.hash = files.length === 1 ? '#/photo/' + created : '#/library';
                    }
                } catch (e) {
                    setError(
                        e instanceof Error && e.name === 'NotReadableError'
                            ? '写真を開けません。写真がこの端末にダウンロードされているか確認してください。'
                            : e instanceof Error && e.name === 'QuotaExceededError'
                              ? '空き容量が足りず、写真を保存できませんでした。端末の空きを増やしてから、もう一度お試しください。'
                              : '保存できない写真があります。25MB以下のJPEG・PNG・WebP・GIFを選び、空き容量を確認してください。',
                    );
                } finally {
                    setSaving((n) => n - 1);
                }
            }
        });
    }
    return (
        <Milestones.Provider value={badges}>
            <Layout page={page} pick={pick} activeCount={activeCount}>
                {analysis.consent}
                <input
                    ref={input}
                    hidden
                    type="file"
                    accept="image/*"
                    multiple
                    onChange={(e) => {
                        save(Array.from(e.target.files ?? []));
                        e.target.value = '';
                    }}
                />
                {!online && (
                    <p className="mb-3 rounded-xl bg-brand-sand-soft p-3 text-sm">
                        オフラインです。写真は図鑑に保存できます。
                    </p>
                )}
                {saving > 0 && (
                    <p role="status" className="mb-3 rounded-xl bg-brand-primary-soft p-3">
                        写真を保存中です（残り{saving}枚）。画面を閉じずにお待ちください。
                    </p>
                )}
                {error && (
                    <p role="alert" className="mb-3 rounded-xl bg-brand-coral-soft p-3">
                        {error}{' '}
                        <button onClick={() => setError('')} className="underline">
                            閉じる
                        </button>
                    </p>
                )}
                {page === 'library' ? (
                    <Library photos={photos} activeCount={activeCount} />
                ) : page === 'settings' ? (
                    <Settings
                        key={id}
                        section={id}
                        options={options}
                        photos={photos}
                        ai={analysis.available}
                        saving={saving > 0}
                    />
                ) : page === 'quiz' ? (
                    <Quiz photos={photos} />
                ) : page === 'magazine' ? (
                    <Magazine key={id} initial={id} photos={photos} />
                ) : page === 'photo' ? (
                    photo ? (
                        <Detail
                            key={id}
                            photo={photo}
                            ai={analysis.available}
                            online={analysis.mode === 'ready'}
                            analyze={analysis.analyze}
                        />
                    ) : (
                        <a className="soft" href="#/library">
                            写真が見つかりません。図鑑へ戻る
                        </a>
                    )
                ) : (
                    <Home photos={photos} pick={pick} activeCount={activeCount} />
                )}
            </Layout>
        </Milestones.Provider>
    );
}

createRoot(document.getElementById('root')!).render(
    <StorageBoundary>
        <App />
    </StorageBoundary>,
);
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {
        const warning = document.createElement('p');
        warning.textContent =
            'オフラインでの起動を準備できませんでした。オンラインで再読み込みしてください。';
        warning.setAttribute('role', 'alert');
        warning.className = 'device-start';
        document.body.prepend(warning);
    });
}

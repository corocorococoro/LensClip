import { useEffect, useRef, useState } from 'react';
import { consentVersion, enqueue, setPreference, type Photo, type Focus } from './db';
import { startQueue } from './queue';

// Only a live positive status can start a sender. The cached service mode
// lets an offline PWA queue new photos, never authorizes a transmission.
type Mode = 'checking' | 'ready' | 'trial' | 'offline' | 'unknown';
const cacheKey = 'lensclip-service-v2';
function cachedMode(): Mode {
    try {
        const mode = localStorage.getItem(cacheKey);
        if (mode === 'ready') return 'offline';
        if (mode === 'trial') return mode;
    } catch {
        /* Storage may be restricted. */
    }
    return 'unknown';
}

export function useAnalysis(consented: boolean, onError: (message: string) => void) {
    const [mode, setMode] = useState<Mode>('checking');
    const [request, setRequest] = useState<{ photo: Photo; focus?: Focus } | 'pick' | 'capture'>();
    const input = useRef<HTMLInputElement>(null);
    const selection = useRef<Promise<boolean>>(Promise.resolve(false));

    useEffect(() => {
        let current: AbortController | undefined;
        let retry: number | undefined;
        async function check() {
            current?.abort();
            clearTimeout(retry);
            const controller = new AbortController();
            current = controller;
            if (!navigator.onLine) {
                setMode(cachedMode());
                return;
            }
            const timer = setTimeout(() => controller.abort(), 3500);
            try {
                const response = await fetch('/api/status', {
                    cache: 'no-store',
                    headers: { 'X-LensClip-Consent': String(consentVersion) },
                    signal: controller.signal,
                });
                const data = await response.json();
                if (!response.ok || typeof data?.enabled !== 'boolean') throw new Error('Status unavailable');
                if (current !== controller) return;
                const value = data.enabled ? 'ready' : 'trial';
                setMode(value);
                try {
                    localStorage.setItem(cacheKey, value);
                } catch {
                    /* Optional cache. */
                }
            } catch {
                if (current !== controller) return;
                setMode(cachedMode());
                retry = window.setTimeout(check, 30000);
            } finally {
                clearTimeout(timer);
            }
        }
        const resume = () => {
            if (!document.hidden) void check();
        };
        void check();
        window.addEventListener('online', check);
        window.addEventListener('offline', check);
        document.addEventListener('visibilitychange', resume);
        return () => {
            current?.abort();
            current = undefined;
            clearTimeout(retry);
            window.removeEventListener('online', check);
            window.removeEventListener('offline', check);
            document.removeEventListener('visibilitychange', resume);
        };
    }, []);

    const available = mode === 'ready' || mode === 'offline';
    useEffect(() => {
        if (mode !== 'ready' || !consented) return;
        return startQueue(() => onError('調べる写真を確認できません。画面を再読み込みしてください。'));
    }, [mode, consented, onError]);

    function act(target: { photo: Photo; focus?: Focus } | 'pick' | 'capture', accept = false) {
        if (available && !consented && !accept) {
            setRequest(target);
            return;
        }
        setRequest(undefined);
        const permission =
            accept && available
                ? setPreference({ consentVersion }).then(
                      () => true,
                      () => {
                          onError('同意を保存できなかったため、写真を送信しませんでした。');
                          return false;
                      },
                  )
                : Promise.resolve(available && consented);
        if (typeof target === 'string') {
            if (target === 'capture') {
                input.current?.setAttribute('capture', 'environment');
                input.current?.removeAttribute('multiple');
            } else {
                input.current?.removeAttribute('capture');
                input.current?.setAttribute('multiple', '');
            }
            // Safari requires the picker to open within the button's click.
            selection.current = permission;
            input.current?.click();
        } else {
            void permission
                .then((ok) => (ok ? enqueue(target.photo, target.focus) : undefined))
                .catch(() => onError('写真を送信待ちにできませんでした。図鑑で記録を確認してください。'));
        }
    }

    return {
        mode,
        available,
        input,
        selection,
        pick: () => act('pick'),
        capture: () => act('capture'),
        analyze: (photo: Photo, focus?: Focus) => act({ photo, focus }),
        consent: request && available && (
            <Consent
                selecting={typeof request === 'string'}
                cropped={typeof request !== 'string' && !!request.focus}
                agree={() => act(request, true)}
                cancel={() => setRequest(undefined)}
            />
        ),
    };
}

export function Consent({
    selecting,
    cropped,
    agree,
    cancel,
}: {
    selecting: boolean;
    cropped: boolean;
    agree: () => void;
    cancel: () => void;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        const node = dialog.current!;
        node.showModal();
        return () => node.close();
    }, []);
    return (
        <dialog
            ref={dialog}
            onCancel={cancel}
            aria-labelledby="consent-title"
            className="device-dialog max-w-sm rounded-2xl bg-white p-4 text-brand-ink shadow-lift backdrop:bg-black/40"
        >
            <div className="overflow-y-auto overscroll-contain" tabIndex={0}>
                <h2 id="consent-title" className="lens-section-title">
                    写真をAIで調べます
                </h2>
                <p className="note mt-2">18歳以上の方のみ利用できます。</p>
                <p className="my-3 leading-relaxed">
                    {selecting
                        ? '今後追加する写真'
                        : cropped
                          ? '選んだ範囲と今後追加する写真'
                          : 'この写真と今後追加する写真'}
                    を縮小してGoogleのGeminiに送ります。写真の位置情報は送りません。
                </p>
                <p className="note">
                    圏外で追加した写真も、次にオンラインで開いたときに送ります。人物や個人情報が写った写真は選ばないでください。
                </p>
                <p className="note mt-2">送信後は取り消せません。</p>
            </div>
            <div className="mt-3 shrink-0">
                <button
                    type="button"
                    className="action w-full"
                    onClick={() => {
                        dialog.current?.close();
                        agree();
                    }}
                >
                    {selecting
                        ? '同意して写真を選ぶ'
                        : cropped
                          ? '同意してこの範囲を送る'
                          : '同意してこの写真を送る'}
                </button>
                <button type="button" className="min-h-11 w-full font-bold text-brand-muted" onClick={cancel}>
                    やめる
                </button>
            </div>
        </dialog>
    );
}

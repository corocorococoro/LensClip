import { useEffect, useRef, useState } from 'react';
import { consentVersion, speechName } from '../shared';
import { db, prefs, setPreference } from './db';

const offline = 'この発音を聞くには、インターネットに接続してください。';
class SpeechLimit extends Error {}

async function generate(name: string, signal: AbortSignal) {
    const response = await fetch('/api/speech', {
        method: 'POST',
        headers: {
            'Content-Type': 'text/plain',
            'X-LensClip-Consent': String(consentVersion),
            'X-LensClip-Speech': '1',
        },
        body: name,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal,
    });
    if (response.status === 429) throw new SpeechLimit();
    if (!response.ok || response.headers.get('Content-Type') !== 'audio/wav') throw new Error();
    return response.arrayBuffer();
}

// Keep only a bounded, disposable cache. Backups never include pronunciation audio.
async function remember(key: string, bytes: ArrayBuffer) {
    await db.transaction('rw', db.voices, db.settings, async () => {
        if (!(await prefs()).speechConsent) return;
        await db.voices.put({ key, bytes, created: Date.now() });
        const oldest = await db.voices.orderBy('created').reverse().offset(100).primaryKeys();
        if (oldest.length) await db.voices.bulkDelete(oldest);
    });
}

export function useSpeech(english?: string) {
    const name = speechName(english ?? '');
    const dialog = useRef<HTMLDialogElement>(null);
    const context = useRef<AudioContext>();
    const request = useRef<AbortController>();
    const playing = useRef<AudioBufferSourceNode>();
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        setError('');
        setLoading(false);
        return () => {
            request.current?.abort();
            request.current = undefined;
            playing.current = undefined;
            void context.current?.close();
            context.current = undefined;
            dialog.current?.close();
        };
    }, [name]);

    async function play(agree = false) {
        if (request.current) return;
        if (!name) return setError('この英語名は読み上げられません。');
        setLoading(true);
        setError('');
        const controller = new AbortController();
        request.current = controller;
        const { signal } = controller;
        const timeout = window.setTimeout(() => controller.abort(), 40_000);
        try {
            // Unlock audio in the tap handler, before waiting for IndexedDB or the network on iOS.
            const audio = (context.current ??= new AudioContext());
            await audio.resume();
            signal.throwIfAborted();
            if (agree) await setPreference({ speechConsent: true });
            if (!(await prefs()).speechConsent) {
                if (!signal.aborted) {
                    if (!navigator.onLine) setError(offline);
                    else dialog.current?.showModal();
                }
                return;
            }
            const key = 'en-v1:' + name;
            async function load() {
                const saved = await db.voices.get(key);
                signal.throwIfAborted();
                if (saved) {
                    try {
                        return await audio.decodeAudioData(saved.bytes);
                    } catch (e) {
                        await db.voices.delete(key);
                        throw e;
                    }
                }
                if (!navigator.onLine) throw new Error();
                const bytes = await generate(name, signal);
                const decoded = await audio.decodeAudioData(bytes.slice(0));
                signal.throwIfAborted();
                // A full device must not prevent playback.
                await remember(key, bytes).catch(() => {});
                return decoded;
            }
            const buffer = navigator.locks
                ? await navigator.locks.request('lensclip-speech', { signal }, load)
                : await load();
            signal.throwIfAborted();
            playing.current?.stop();
            const source = audio.createBufferSource();
            source.buffer = buffer;
            source.connect(audio.destination);
            source.start();
            playing.current = source;
        } catch (e) {
            if (request.current === controller)
                setError(
                    !navigator.onLine
                        ? offline
                        : e instanceof SpeechLimit
                          ? '今は音声を作れません。時間をおいてお試しください。'
                          : '再生できませんでした。もう一度お試しください。',
                );
        } finally {
            clearTimeout(timeout);
            if (request.current === controller) {
                request.current = undefined;
                setLoading(false);
            }
        }
    }

    const feedback = (
        <>
            {error && (
                <p className="note text-center" role="status">
                    {error}
                </p>
            )}
            <dialog
                ref={dialog}
                aria-labelledby="speech-title"
                className="device-dialog max-w-sm rounded-2xl bg-white p-4 text-brand-ink shadow-lift backdrop:bg-black/40"
            >
                <div className="overflow-y-auto overscroll-contain">
                    <h2 id="speech-title" className="lens-section-title">
                        英語の発音を聞く
                    </h2>
                    <p className="my-3 leading-relaxed">
                        発音を聞くときに、英語名だけをGoogleのGeminiに送ります。このブラウザに保存した音声は、圏外でも聞けます。
                    </p>
                </div>
                <div className="mt-3 shrink-0">
                    <button
                        type="button"
                        className="action w-full"
                        onClick={() => {
                            dialog.current?.close();
                            void play(true);
                        }}
                    >
                        同意して再生
                    </button>
                    <button
                        type="button"
                        className="min-h-11 w-full font-bold text-brand-muted"
                        onClick={() => dialog.current?.close()}
                    >
                        やめる
                    </button>
                </div>
            </dialog>
        </>
    );
    return { speak: () => void play(), loading, error, feedback };
}

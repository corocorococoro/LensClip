import { Consent } from './Analysis';
import { filterByTag, origin } from './navigation';
import { useContext, useEffect, useRef, useState } from 'react';
import LocationMap from '@/Components/LocationMap';
import { useSpeech } from './Speech';
import SubjectPhoto, { Pencil } from './SubjectPhoto';
import { categories, category, tags } from '../shared';
import {
    consentVersion,
    prefs,
    setPreference,
    enqueue,
    cancelPending,
    db,
    removePhoto,
    waiting,
    type Photo,
    type Focus,
} from './db';
import { Milestones, date, label, usePicture } from './ui';

function reading(name: string) {
    return name
        .normalize('NFKC')
        .replace(/\s/g, '')
        .toLowerCase()
        .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
}

function Editor({ photo, close, ai }: { photo: Photo; ai: boolean; close: () => void }) {
    const [error, setError] = useState('');
    const [correct, setCorrect] = useState(false);
    const [title, setTitle] = useState(photo.title);
    const editor = useRef<HTMLFormElement>(null);
    const regenerate = useRef<HTMLButtonElement>(null);
    const [ask, setAsk] = useState(false);
    useEffect(() => {
        editor.current?.scrollIntoView({ block: 'start' });
    }, []);
    const changed = photo.result && reading(title) !== reading(photo.title);
    return (
        <form
            className="panel space-y-3"
            ref={editor}
            onSubmit={async (e) => {
                e.preventDefault();
                const data = new FormData(e.currentTarget);
                const title = String(data.get('title')).trim();
                const parsed = tags.safeParse([
                    ...new Set(
                        String(data.get('tags'))
                            .split(/[,、\s]+/)
                            .filter(Boolean),
                    ),
                ]);
                if (!parsed.success) return setError('タグは1つ30文字以内で、10個までです。');
                const next = data.get('category');
                const corrected = changed && data.get('edit') === 'correct' ? photo.result : null;
                const categoryId = next ? category.parse(next) : null;
                try {
                    const update =
                        corrected &&
                        ai &&
                        (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'regenerate';
                    if (update && (await prefs()).consentVersion !== consentVersion) {
                        setAsk(true);
                        return;
                    }
                    const saved = await db.transaction('rw', db.photos, db.settings, async () => {
                        if (update && (await prefs()).consentVersion !== consentVersion) return 0;
                        return db.photos
                            .where('id')
                            .equals(photo.id)
                            .filter(
                                (row) =>
                                    (!update || (!row.blocked && row.phase !== 'blocked')) &&
                                    !waiting.includes(row.phase) &&
                                    JSON.stringify(row.result) === JSON.stringify(photo.result) &&
                                    row.title === photo.title &&
                                    row.category === photo.category &&
                                    JSON.stringify(row.tags) === JSON.stringify(photo.tags) &&
                                    row.phase === photo.phase,
                            )
                            .modify({
                                title,
                                correcting: update ? true : undefined,
                                ...(update ? { attempts: 0, due: 0, focus: undefined } : {}),
                                tags: corrected
                                    ? parsed.data.filter((tag) => !corrected.tags.includes(tag))
                                    : parsed.data,
                                category: corrected && categoryId === corrected.category ? null : categoryId,
                                ...(photo.phase === 'unidentified' && title && title !== photo.title
                                    ? {
                                          phase: photo.result ? ('completed' as const) : ('saved' as const),
                                          focus: undefined,
                                      }
                                    : {}),
                                ...(corrected
                                    ? {
                                          originalResult: corrected,
                                          result: null,
                                          phase: update ? ('pending' as const) : ('saved' as const),
                                      }
                                    : {}),
                                ...(data.has('removeGps') ? { gps: null } : {}),
                            });
                    });
                    if (!saved)
                        return setError('別の画面で更新されました。編集を閉じて内容をご確認ください。');
                    close();
                } catch {
                    setError('変更を保存できません。空き容量をご確認ください。');
                }
            }}
        >
            <label className="block">
                名前
                <input
                    name="title"
                    className="lens-field mt-1"
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                />
            </label>
            {changed && (
                <fieldset className="rounded-xl bg-brand-canvas p-3">
                    <legend className="sr-only">名前の変更</legend>
                    <label className="flex min-h-11 items-center gap-2">
                        <input
                            type="radio"
                            required
                            name="edit"
                            value="spelling"
                            onChange={() => setCorrect(false)}
                        />
                        表記だけ直す
                    </label>
                    <label className="flex min-h-11 items-center gap-2">
                        <input
                            type="radio"
                            required
                            name="edit"
                            value="correct"
                            onChange={() => setCorrect(true)}
                        />
                        別のものに訂正する
                    </label>
                    <p className="note">
                        別のものに訂正すると、元の説明・分類・タグは「前の判定」に移ります。
                    </p>
                </fieldset>
            )}
            <label className="block">
                カテゴリ
                <select className="lens-field mt-1" name="category" defaultValue={photo.category ?? ''}>
                    <option value="">未分類</option>
                    {Object.entries(categories).map(([id, name]) => (
                        <option key={id} value={id}>
                            {name}
                        </option>
                    ))}
                </select>
            </label>
            <label className="block">
                タグ（スペースで区切る）
                <input name="tags" className="lens-field mt-1" defaultValue={photo.tags.join(' ')} />
            </label>
            {photo.gps && (
                <label className="block">
                    <input type="checkbox" name="removeGps" /> この記録から撮影場所を削除
                </label>
            )}
            {error && <p role="alert">{error}</p>}
            <div className="flex gap-3">
                <button
                    className={changed && correct && ai ? 'soft' : 'action'}
                    disabled={!!changed && !title.trim()}
                >
                    {changed && correct && ai ? '名前だけ保存する' : '保存する'}
                </button>
                <button type="button" className="soft" onClick={close}>
                    キャンセル
                </button>
            </div>
            {changed && correct && ai && (
                <div className="space-y-2">
                    <p className="note">
                        説明も直す場合は、写真と入力した名前をGoogleのGeminiに送ります。カテゴリとタグも更新されます。
                    </p>
                    <button className="action" value="regenerate" ref={regenerate} disabled={!title.trim()}>
                        名前を保存して説明も更新
                    </button>
                </div>
            )}
            {ask && (
                <Consent
                    selecting={false}
                    cropped={false}
                    cancel={() => setAsk(false)}
                    agree={async () => {
                        setAsk(false);
                        try {
                            await setPreference({ consentVersion });
                            if (regenerate.current) editor.current?.requestSubmit(regenerate.current);
                        } catch {
                            setError('同意を保存できなかったため、送信していません。');
                        }
                    }}
                />
            )}
        </form>
    );
}

const actionIcons = {
    edit: 'M12 20h9 M16 4a2.83 2.83 0 0 1 4 4L8 20l-5 1 1-5Z M14 6l4 4',
    analyze: 'M3 11a9 9 0 1 1 2.6 7.4 M3 4v7h7',
    crop: 'M8 3H5a2 2 0 0 0-2 2v3 M16 3h3a2 2 0 0 1 2 2v3 M8 21H5a2 2 0 0 1-2-2v-3 M16 21h3a2 2 0 0 0 2-2v-3 M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
    remove: 'M3 6h18 M9 6V3h6v3 M5 6l1 14a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-14 M10 10v7 M14 10v7',
};

function PhotoAction({
    icon,
    children,
    onClick,
}: {
    icon: keyof typeof actionIcons;
    children: string;
    onClick: () => void;
}) {
    const remove = icon === 'remove';
    return (
        <button
            type="button"
            onClick={onClick}
            className={
                'flex min-h-[52px] w-full items-center gap-3 px-4 py-3 text-left text-[15px] font-semibold focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-primary ' +
                (remove
                    ? 'text-red-700 hover:bg-red-50 active:bg-red-100'
                    : 'text-brand-ink hover:bg-brand-canvas active:bg-brand-primary-soft')
            }
        >
            <svg
                className={remove ? 'h-5 w-5 shrink-0' : 'h-5 w-5 shrink-0 text-brand-primary-dark'}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
            >
                <path d={actionIcons[icon]} />
            </svg>
            {children}
        </button>
    );
}

function candidatesFor(photo: Photo) {
    if (!photo.result) return [];
    const { alternatives = [], selectedIndex = 0, box_2d, ...current } = photo.result;
    const cards = [...alternatives];
    cards.splice(selectedIndex, 0, {
        ...current,
        name: photo.title || current.name,
        category: photo.category ?? current.category,
        tags: photo.tags,
    });
    return cards;
}

function Confidence({ value }: { value?: number }) {
    if (value === undefined || value <= 0) return null;
    const percent = Math.round(value * 100) + '%';
    const color =
        value > 0.8
            ? 'bg-emerald-100 text-emerald-700'
            : value > 0.5
              ? 'bg-amber-100 text-amber-700'
              : 'bg-red-100 text-red-700';
    return (
        <span className={'shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold tabular-nums ' + color}>
            <span className="sr-only">AIの確信度 </span>
            {percent}
        </span>
    );
}

export default function Detail({
    photo,
    ai,
    online,
    analyze,
}: {
    photo: Photo;
    ai: boolean;
    online: boolean;
    analyze: (photo: Photo, focus?: Focus) => void;
}) {
    const back = origin();
    const badges = useContext(Milestones).get(photo.id);
    const trigger = useRef<HTMLButtonElement>(null);
    const [menuOpen, setMenuOpen] = useState(false);
    const menu = useRef<HTMLDivElement>(null);
    useEffect(() => {
        if (menuOpen) menu.current?.scrollIntoView({ block: 'nearest' });
    }, [menuOpen]);
    const url = usePicture(photo.id);
    const [showCategories, setShowCategories] = useState(false);
    const categoryDialog = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        if (showCategories) categoryDialog.current?.showModal();
    }, [showCategories]);
    async function changeCategory(next: Photo['category']) {
        try {
            const count = await db.photos
                .where('id')
                .equals(photo.id)
                .filter((p) => !waiting.includes(p.phase) && p.category === photo.category)
                .modify({ category: next });
            if (!count) throw new Error();
            categoryDialog.current?.close();
        } catch {
            categoryDialog.current?.close();
            setError('カテゴリを変更できませんでした。写真を開き直してください。');
        }
    }
    const [editing, setEditing] = useState(false);
    const [error, setError] = useState('');
    const [preview, setPreview] = useState<number>();
    const cards = candidatesFor(photo);
    const saved = photo.result?.selectedIndex ?? 0;
    const alternative = preview === undefined || preview === saved ? undefined : cards[preview];
    const speech = useSpeech(alternative?.english ?? photo.result?.english);
    useEffect(() => {
        setPreview(undefined);
    }, [photo.phase, photo.result?.name, editing]);
    const busy = waiting.includes(photo.phase);
    const result = alternative ?? photo.result;
    async function choose() {
        if (!photo.result || !alternative || busy || photo.blocked) return;
        const next = {
            ...alternative,
            box_2d: photo.result.box_2d,
            selectedIndex: preview,
            alternatives: cards.filter((_, index) => index !== preview),
        };
        try {
            const count = await db.photos
                .where('id')
                .equals(photo.id)
                .filter(
                    (p) =>
                        p.phase === photo.phase &&
                        p.title === photo.title &&
                        JSON.stringify(p.result) === JSON.stringify(photo.result) &&
                        JSON.stringify(p.tags) === JSON.stringify(photo.tags) &&
                        p.category === photo.category,
                )
                .modify({
                    title: next.name,
                    category: next.category,
                    tags: next.tags,
                    result: next,
                    phase: 'completed',
                    focus: undefined,
                });
            if (!count) throw new Error();
            setPreview(undefined);
        } catch {
            setError('候補を保存できません。写真を開き直してください。');
        }
    }
    const pending = photo.phase === 'pending' || photo.phase === 'retry_wait';
    const unidentified = photo.phase === 'unidentified';
    const savedWithoutName = unidentified && !result && !photo.title;
    const retry = ['unknown', 'unavailable', 'failed'].includes(photo.phase);
    const canAnalyze = ai && !busy && !photo.blocked && photo.phase !== 'blocked';
    const [choosing, setChoosing] = useState(false);
    const selectable =
        canAnalyze && !alternative && !editing && (!!result || unidentified || !!photo.originalResult);
    useEffect(() => {
        if (!selectable) setChoosing(false);
    }, [selectable]);
    function closeMenu() {
        setMenuOpen(false);
    }
    const retryFocus = retry || unidentified ? photo.focus : undefined;
    const target = retryFocus ? '同じ範囲' : '写真全体';
    const analyzeLabel = photo.correcting
        ? '説明の更新をやり直す'
        : photo.phase === 'unknown'
          ? target + 'をもう一度送る'
          : result || retry || unidentified
            ? target + 'を調べ直す'
            : 'この写真を調べる';
    function menuNote() {
        if (busy)
            return pending ? '送信待ちです。送信を取り消すと編集できます。' : '調べ終わると編集できます。';
        if (photo.blocked || photo.phase === 'blocked') return 'この写真は再送できません。';
        if (!ai) return result || retry || unidentified ? '今は写真を調べられません。' : null;
        if (choosing) return '範囲を選択中です。「やめる」で元に戻れます。';
        return null;
    }
    const note = menuNote();
    function send() {
        closeMenu();
        if (photo.correcting) {
            if (confirm('写真と訂正した名前をもう一度Geminiに送りますか？'))
                void enqueue(photo, undefined, true).catch(() =>
                    setError('送信できません。図鑑を開き直してください。'),
                );
            return;
        }
        if (
            (photo.title || photo.category || photo.tags.length) &&
            !confirm(
                (retryFocus ? '選んだ範囲をもう一度送りますか？' : '写真全体をAIに送りますか？') +
                    '判定に成功すると、今の名前・カテゴリ・タグが置き換わります。',
            )
        )
            return;
        analyze(photo, retryFocus);
    }
    async function remove() {
        closeMenu();
        if (
            !confirm(
                'この写真と記録を図鑑から削除しますか？\n削除は取り消せません。端末の写真アプリには影響しません。',
            )
        )
            return;
        try {
            await removePhoto(photo.id);
            if (back && back.hash !== '#/') history.back();
            else location.replace('#/library');
        } catch {
            setError('写真を削除できませんでした。図鑑を開き直してください。');
        }
    }

    return (
        <section className="space-y-2 [overflow-wrap:anywhere]">
            <div className="flex items-center justify-between">
                <a
                    href={back?.hash ?? '#/library'}
                    onClick={(e) => {
                        if (back) {
                            e.preventDefault();
                            history.back();
                        }
                    }}
                    className="inline-flex min-h-11 items-center font-bold text-brand-primary-dark"
                >
                    ‹ {back?.label ?? '図鑑へ戻る'}
                </a>
                {!editing && !alternative && (
                    <div
                        className="relative"
                        onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                                closeMenu();
                                trigger.current?.focus();
                            }
                        }}
                        onBlur={(e) => {
                            if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) closeMenu();
                        }}
                    >
                        <button
                            type="button"
                            ref={trigger}
                            aria-label="写真のメニュー"
                            aria-expanded={menuOpen}
                            onClick={() => setMenuOpen((open) => !open)}
                            className="soft relative z-20 text-xl"
                        >
                            •••
                        </button>
                        {menuOpen && (
                            <>
                                <div aria-hidden="true" className="fixed inset-0 z-10" onClick={closeMenu} />
                                <div
                                    role="group"
                                    aria-label="写真の操作"
                                    ref={menu}
                                    className="absolute right-0 z-20 mt-2 w-64 max-w-[calc(100vw-2rem)] divide-y divide-brand-line overflow-hidden rounded-2xl border border-brand-line bg-white shadow-lift"
                                >
                                    {!busy && (
                                        <PhotoAction
                                            icon="edit"
                                            onClick={() => {
                                                closeMenu();
                                                setEditing(true);
                                            }}
                                        >
                                            記録を編集
                                        </PhotoAction>
                                    )}
                                    {canAnalyze && !choosing && (
                                        <PhotoAction icon="analyze" onClick={send}>
                                            {analyzeLabel}
                                        </PhotoAction>
                                    )}
                                    {selectable && !choosing && (
                                        <PhotoAction
                                            icon="crop"
                                            onClick={() => {
                                                closeMenu();
                                                setChoosing(true);
                                            }}
                                        >
                                            範囲を選んで調べる
                                        </PhotoAction>
                                    )}
                                    {note && (
                                        <p className="bg-brand-canvas px-4 py-3 text-sm leading-relaxed text-brand-muted">
                                            {note}
                                        </p>
                                    )}
                                    <PhotoAction icon="remove" onClick={remove}>
                                        図鑑から削除
                                    </PhotoAction>
                                </div>
                            </>
                        )}
                    </div>
                )}
            </div>
            {showCategories && (
                <dialog
                    onClose={() => setShowCategories(false)}
                    className="device-dialog max-w-sm rounded-2xl bg-white p-4 backdrop:bg-black/40"
                    ref={categoryDialog}
                    aria-label="カテゴリを変更"
                >
                    <h2 className="lens-section-title mb-2">カテゴリを変更</h2>
                    <div className="grid grid-cols-2 gap-2">
                        {category.options.map((id) => (
                            <button
                                className="soft aria-pressed:ring-2"
                                key={id}
                                aria-pressed={id === photo.category}
                                onClick={() => changeCategory(id)}
                            >
                                {categories[id]}
                            </button>
                        ))}
                    </div>
                    <button
                        className="mt-2 min-h-11 w-full font-bold"
                        onClick={() => categoryDialog.current?.close()}
                    >
                        キャンセル
                    </button>
                </dialog>
            )}
            <SubjectPhoto
                key={photo.phase}
                url={url}
                editCategory={!alternative && !editing && !busy ? () => setShowCategories(true) : undefined}
                photo={
                    alternative
                        ? { ...photo, title: alternative.name, category: alternative.category }
                        : photo
                }
                selectable={selectable}
                choosing={choosing}
                setChoosing={setChoosing}
                select={(point) => analyze(photo, point)}
            />
            {unidentified ? (
                !editing &&
                !choosing && (
                    <div className="text-center" role="status">
                        {savedWithoutName && (
                            <div className="flex flex-wrap items-baseline justify-center gap-x-3">
                                <span className="font-bold">{label.saved}</span>
                                <span className="text-xs text-brand-muted">{date(photo.created)}</span>
                            </div>
                        )}
                        <p className="note">
                            {result || photo.title
                                ? '今回は名前が分からなかったため、元の記録を残しました。'
                                : label.unidentified}
                        </p>
                    </div>
                )
            ) : (
                <div className={photo.phase === 'completed' ? 'sr-only' : 'text-center'}>
                    <span
                        role="status"
                        className="rounded-full bg-brand-primary-soft px-3 py-1 text-sm font-bold text-brand-primary-dark"
                    >
                        {photo.correcting && busy
                            ? '説明を更新しています'
                            : photo.correcting && retry
                              ? '名前は保存しました。説明を更新できませんでした。'
                              : label[photo.phase]}
                    </span>
                </div>
            )}
            {pending && (
                <div className="space-y-2">
                    {!ai ? (
                        <p className="note">
                            写真は図鑑に残っています。調べられるようになるまで送信を待ちます。
                        </p>
                    ) : (
                        !online && (
                            <p className="note">
                                写真を保存しました。ネットにつながった状態でアプリを開くと調べます。
                            </p>
                        )
                    )}
                    <button
                        className="soft"
                        onClick={async () => {
                            try {
                                if (!(await cancelPending(photo.id)))
                                    setError('送信が始まったため、取り消せません。');
                            } catch {
                                setError('送信を取り消せませんでした。');
                            }
                        }}
                    >
                        送信を取り消す
                    </button>
                </div>
            )}
            {photo.focus && !busy && canAnalyze && !unidentified && (
                <p className="note">
                    選んだ範囲を判定できませんでした。{result && '前の判定を表示しています。'}
                </p>
            )}
            {photo.phase === 'unknown' && <p>写真は図鑑に残っています。自動では再送しません。</p>}
            {ai && photo.phase === 'unavailable' && (
                <p>写真は図鑑に残っています。時間をおいてからお試しください。</p>
            )}
            {canAnalyze && retry && !editing && !choosing && (
                <button className="soft" onClick={send}>
                    {analyzeLabel}
                </button>
            )}
            {!editing && retry && photo.correcting && (
                <button
                    className="soft"
                    onClick={() =>
                        void db.photos
                            .where('id')
                            .equals(photo.id)
                            .filter((p) => p.phase === photo.phase && !!p.correcting)
                            .modify({ phase: 'saved', correcting: undefined })
                            .catch(() => setError('保存できませんでした。'))
                    }
                >
                    名前だけ残す
                </button>
            )}
            {editing && !busy ? (
                <Editor ai={canAnalyze} photo={photo} close={() => setEditing(false)} />
            ) : (
                <>
                    <div className="flex items-center justify-center gap-3 text-center">
                        <h1
                            className={
                                !photo.title && (unidentified || busy)
                                    ? 'sr-only'
                                    : 'min-w-0 text-3xl font-bold tracking-[-0.035em]'
                            }
                        >
                            {alternative?.name || photo.title || '写真の詳細'}
                        </h1>
                        {photo.title && !alternative && !busy && (
                            <button
                                aria-label="名前を直す"
                                className="lens-icon-button h-10 w-10 shrink-0"
                                onClick={() => setEditing(true)}
                            >
                                <Pencil />
                            </button>
                        )}
                        {!busy && !photo.blocked && <Confidence value={result?.confidence} />}
                    </div>
                    {result && (
                        <>
                            {result.english && (
                                <div className="flex items-center justify-center gap-2">
                                    <span className="min-w-0 text-lg font-medium capitalize text-slate-500">
                                        {result.english}
                                    </span>
                                    <button
                                        className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-brand-muted hover:bg-brand-primary-soft"
                                        aria-label={result.english + 'を読み上げる'}
                                        disabled={speech.loading}
                                        aria-busy={speech.loading}
                                        onClick={speech.speak}
                                    >
                                        {speech.loading ? (
                                            <span
                                                aria-hidden="true"
                                                className="h-5 w-5 animate-spin rounded-full border-2 border-current border-t-transparent"
                                            />
                                        ) : (
                                            <svg
                                                width="21"
                                                height="21"
                                                viewBox="0 0 24 24"
                                                fill="none"
                                                stroke="currentColor"
                                                strokeWidth="2"
                                                aria-hidden="true"
                                            >
                                                <path d="M3 9h4l5-4v14l-5-4H3Z M16 8q4 4 0 8 M19 5q7 7 0 14" />
                                            </svg>
                                        )}
                                    </button>
                                </div>
                            )}
                            {speech.feedback}
                            {cards.length > 1 && !photo.blocked && !busy && !choosing && (
                                <section
                                    aria-label="これかも？"
                                    className="rounded-2xl border border-brand-line bg-brand-cream-soft p-3"
                                >
                                    <h2 className="mb-2 flex items-center gap-2 font-bold text-brand-ink">
                                        <span
                                            className="grid h-6 w-6 place-items-center rounded-full bg-brand-cream text-xs font-black"
                                            aria-hidden="true"
                                        >
                                            ?
                                        </span>
                                        これかも？
                                    </h2>
                                    <div className="scrollbar-hide flex gap-2 overflow-x-auto">
                                        {cards.map((card, i) => (
                                            <button
                                                key={i}
                                                aria-pressed={(preview ?? saved) === i}
                                                className="min-h-11 max-w-full shrink-0 rounded-full border border-brand-line bg-white px-4 py-2 text-sm font-medium [overflow-wrap:anywhere] aria-pressed:border-brand-primary aria-pressed:bg-brand-primary aria-pressed:text-white"
                                                onClick={() => setPreview(i === saved ? undefined : i)}
                                            >
                                                {card.name}
                                                {card.confidence !== undefined && (
                                                    <span className="ml-1 text-xs tabular-nums">
                                                        {Math.round(card.confidence * 100)}%
                                                    </span>
                                                )}
                                            </button>
                                        ))}
                                    </div>
                                    {alternative && (
                                        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                                            <p className="text-xs text-brand-muted">
                                                この名前で図鑑に残しますか？
                                            </p>
                                            <button className="action" onClick={choose}>
                                                この名前にする
                                            </button>
                                        </div>
                                    )}
                                </section>
                            )}
                            <p className="rounded-xl bg-brand-primary-soft px-4 py-3 text-balance text-center text-lg font-medium leading-relaxed">
                                {result.description}
                            </p>

                            {result.facts.length > 0 && (
                                <div className="px-1 pb-2 pt-3">
                                    <div className="mb-1 flex items-center gap-2">
                                        <span className="text-lg text-brand-primary-dark" aria-hidden="true">
                                            ✦
                                        </span>
                                        <span className="font-bold text-brand-ink">もう少し知ってみよう</span>
                                    </div>
                                    <ul className="space-y-2 text-sm leading-relaxed text-brand-muted">
                                        {result.facts.map((fact, i) => (
                                            <li key={i} className="flex items-start gap-2">
                                                <span className="text-brand-primary-dark" aria-hidden="true">
                                                    •
                                                </span>
                                                <span>{fact}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </div>
                            )}

                            {result.questions.length > 0 && (
                                <div className="border-t border-brand-line px-1 py-3">
                                    <div className="mb-1 flex items-center gap-2">
                                        <span
                                            className="text-lg font-bold text-brand-primary-dark"
                                            aria-hidden="true"
                                        >
                                            ?
                                        </span>
                                        <span className="font-bold text-brand-ink">一緒に見てみよう</span>
                                    </div>
                                    <ul className="space-y-1 pl-4 text-sm leading-relaxed text-brand-muted">
                                        {result.questions.map((q, i) => (
                                            <li key={i}>• {q}</li>
                                        ))}
                                    </ul>
                                </div>
                            )}
                        </>
                    )}
                    {badges && (
                        <div className="flex flex-wrap justify-center gap-2">
                            {badges.map((b) => (
                                <span
                                    key={b}
                                    className="inline-flex items-center gap-1.5 rounded-full bg-brand-primary-soft px-3 py-1 text-sm font-bold text-brand-primary-dark"
                                >
                                    <span aria-hidden="true">✦</span>
                                    {b}
                                </span>
                            ))}
                        </div>
                    )}
                    {!!result?.lookFor?.length && (
                        <section className="panel">
                            <h2 className="font-bold">見分けるポイント</h2>
                            <ul className="list-disc pl-5">
                                {result.lookFor.map((point, i) => (
                                    <li key={i}>{point}</li>
                                ))}
                            </ul>
                        </section>
                    )}
                    {result?.caution && (
                        <section className="panel bg-brand-cream">
                            <h2 className="font-bold">気をつけたいこと</h2>
                            <p>{result.caution}</p>
                        </section>
                    )}
                    {!alternative && photo.tags.length > 0 && (
                        <div className="flex flex-wrap justify-center gap-2">
                            {photo.tags.map((t) => (
                                <button
                                    onClick={() => filterByTag(t)}
                                    key={t}
                                    className="min-w-0 max-w-full rounded-full bg-brand-sand-soft px-3 py-1.5 text-sm font-bold [word-break:break-word]"
                                >
                                    #{t}
                                </button>
                            ))}
                        </div>
                    )}
                    {!busy && photo.gps && <LocationMap {...photo.gps} online={navigator.onLine} />}
                    {!savedWithoutName && <p className="note text-center">{date(photo.created)}</p>}
                    {result && (
                        <p className="note">
                            AIの判定には間違いがあります。食べられるか、安全かの判断には使わないでください。
                        </p>
                    )}
                    {photo.originalResult && (
                        <details className="panel space-y-2">
                            <summary className="cursor-pointer font-bold">前の判定</summary>
                            <p>
                                {photo.originalResult.name} {photo.originalResult.english}
                            </p>
                            <p className="note">
                                {categories[photo.originalResult.category]}　
                                {photo.originalResult.tags.join(' ')}
                            </p>
                            <p>{photo.originalResult.description}</p>
                            {photo.originalResult.facts.map((fact, i) => (
                                <p key={i}>{fact}</p>
                            ))}
                            {photo.originalResult.questions.map((q, i) => (
                                <p key={i}>{q}</p>
                            ))}
                            <p className="note">食べられるか、安全かの判断には使わないでください。</p>
                        </details>
                    )}
                </>
            )}
            {error && <p role="alert">{error}</p>}
        </section>
    );
}

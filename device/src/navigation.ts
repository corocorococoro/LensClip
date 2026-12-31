import type { LibraryViewMode } from '@/types/models';

// Keep private filters in this tab's memory. Only a random key goes into browser history.
export type Place = {
    hash: string;
    top: number;
    from?: string;
    library?: {
        query: string;
        mode: LibraryViewMode;
        pending: boolean;
        limit: number;
        category: string;
        tag: string;
    };
    map?: { lat: number; lng: number; zoom: number };
    issue?: string;
};
const places = new Map<string, Place>();
let key = '';
let nextTag = '';
function enter(): Place {
    const previous = key;
    key = history.state?.lensclip;
    const known = places.get(key);
    if (known && known.hash === location.hash) return known;
    key = crypto.randomUUID();
    history.replaceState({ lensclip: key }, '');
    const place: Place = { hash: location.hash, top: 0, from: previous };
    if (nextTag && location.hash === '#/library')
        place.library = { query: '', mode: 'date', pending: false, limit: 60, category: '', tag: nextTag };
    nextTag = '';
    places.set(key, place);
    if (places.size > 64) places.delete(places.keys().next().value!);
    return place;
}
history.scrollRestoration = 'manual';
export let place = enter();
export function navigate() {
    place.top = window.scrollY;
    place = enter();
}
export function filterByTag(tag: string) {
    nextTag = tag;
    location.hash = '#/library';
}
export function origin() {
    const hash = places.get(place.from ?? '')?.hash;
    if (hash === undefined) return;
    if (hash.startsWith('#/magazine')) return { hash, label: '月刊図鑑へ戻る' };
    if (hash === '#/library') return { hash, label: '図鑑へ戻る' };
    if (!hash || hash === '#/') return { hash: '#/', label: 'ホームへ戻る' };
}

export function forgetPlaces() {
    places.clear();
    nextTag = '';
    place = { hash: location.hash, top: 0 };
    places.set(key, place);
}

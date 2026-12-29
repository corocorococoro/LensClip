import { DurableObject } from 'cloudflare:workers';
export { default } from './api';

// One counter for the entire deployment, no photos, device identifiers or IPs.
export class DailyBudget extends DurableObject {
    async reserve(limit: number) {
        const storage = this.ctx.storage;
        return storage.transaction(async (txn) => {
            const day = new Date().toISOString().slice(0, 10);
            const counter = await txn.get<{ day: string; count: number }>('usage');
            const count = counter?.day === day ? counter.count : 0;
            if (count >= limit) return false;
            await txn.put('usage', { day, count: count + 1 });
            return true;
        });
    }
}

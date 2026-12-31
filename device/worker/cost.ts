// Google standard tier, USD per million tokens. Never record raw provider data.
// https://ai.google.dev/gemini-api/docs/pricing
export function estimate(model: string, input: unknown, output: unknown, day: string) {
    if (
        typeof input !== 'number' ||
        typeof output !== 'number' ||
        !Number.isSafeInteger(input) ||
        !Number.isSafeInteger(output) ||
        input < 0 ||
        output < 0
    )
        return null;
    const rates =
        model === 'gemini-3.5-flash-lite'
            ? [0.3, 2.5]
            : model === 'gemini-3.8-flash-tts'
              ? day < '2027-01-01'
                  ? [0.5, 9]
                  : [1, 18]
              : null;
    return rates ? Math.round(input * rates[0] + output * rates[1]) : null;
}

export function recordUsage(model: string, input: unknown, total: unknown) {
    const day = new Date().toISOString().slice(0, 10);
    const cost = estimate(
        model,
        input,
        typeof total === 'number' && typeof input === 'number' ? total - input : null,
        day,
    );
    const metric = {
        event: 'lensclip_cost',
        day,
        kind: model.endsWith('-tts') ? 'speech' : 'photo',
        estimatedMicroUSD: cost,
    };
    if (cost === null) console.warn(metric);
    else console.info(metric);
}

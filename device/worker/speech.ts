import { recordUsage } from './cost.ts';
import { AnalysisFailure, failure } from './provider.ts';

// The client supplies only the transcript. Model, pronunciation and voice stay fixed here.
export const speechModel = 'gemini-3.8-flash-tts';
const voice = 'Iapetus';
const maxWavBytes = 24_000 * 2 * 12 + 1024;

type Interaction = {
    usage?: { total_input_tokens?: number; total_tokens?: number };
    status: string;
    steps?: { type: string; content?: { type: string; mime_type?: string; data?: string }[] }[];
};

export async function pronounce(english: string, apiKey: string) {
    const response = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
        method: 'POST',
        redirect: 'manual',
        signal: AbortSignal.timeout(30_000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey.trim() },
        body: JSON.stringify({
            model: speechModel,
            store: false,
            input: [
                {
                    type: 'user_input',
                    content: [
                        {
                            type: 'text',
                            text: english,
                            annotations: [
                                {
                                    type: 'speech_metadata',
                                    style: 'Clear, natural American English, slightly slow.',
                                },
                            ],
                        },
                    ],
                },
            ],
            response_format: { type: 'audio', mime_type: 'audio/wav' },
            generation_config: { speech_config: [{ voice }] },
        }),
    });
    if (!response.ok) throw await failure(response);
    const result = await response.json<Interaction>();
    recordUsage(speechModel, result.usage?.total_input_tokens, result.usage?.total_tokens);
    const audio = result.steps
        ?.filter((s) => s.type === 'model_output')
        .flatMap((s) => s.content ?? [])
        .filter((c) => c.type === 'audio');
    const clip = audio?.[0];
    if (
        result.status !== 'completed' ||
        audio?.length !== 1 ||
        !clip?.data ||
        (clip.mime_type && clip.mime_type.split(';')[0].trim() !== 'audio/wav') ||
        clip.data.length > 4 * Math.ceil(maxWavBytes / 3)
    )
        throw new AnalysisFailure('output');
    const raw = atob(clip.data);
    if (
        raw.length <= 44 ||
        raw.length > maxWavBytes ||
        !raw.startsWith('RIFF') ||
        raw.slice(8, 12) !== 'WAVE'
    )
        throw new AnalysisFailure('output');
    const bytes = new Uint8Array(raw.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = raw.charCodeAt(i);
    return new Response(bytes, {
        headers: {
            'Content-Type': 'audio/wav',
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
        },
    });
}

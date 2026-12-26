<?php

namespace App\Http\Controllers;

use App\Actions\RetryObservationAction;
use App\Actions\SelectObservationCandidateAction;
use App\Actions\StartObservationCorrectionAction;
use App\Actions\UpdateObservationTagsAction;
use App\Http\Requests\CorrectObservationRequest;
use App\Http\Requests\DestroyAllObservationsRequest;
use App\Http\Requests\StoreObservationRequest;
use App\Http\Requests\UpdateObservationCategoryRequest;
use App\Http\Requests\UpdateObservationTagsRequest;
use App\Http\Requests\UpdateObservationTitleRequest;
use App\Http\Resources\ObservationResource;
use App\Models\Observation;
use App\Models\Tag;
use App\Services\ObservationService;
use App\Services\ObservationUploadService;
use App\Support\CategoryCatalog;
use App\Support\ObservationSummary;
use Illuminate\Http\RedirectResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;
use Inertia\Inertia;
use Inertia\Response;
use Intervention\Image\Exceptions\DecoderException;

class ObservationController extends Controller
{
    protected $observationService;

    public function __construct(
        ObservationService $observationService,
        private RetryObservationAction $retryAction,
        private UpdateObservationTagsAction $updateTagsAction,
        private SelectObservationCandidateAction $selectCandidateAction,
        private StartObservationCorrectionAction $startCorrectionAction,
    ) {
        $this->observationService = $observationService;
    }

    /**
     * Display a listing of the observations.
     */
    public function index(Request $request)
    {
        $activity = $request->boolean('activity');
        $viewMode = $activity ? 'date' : $request->get('view', 'date');
        $perPage = config('library.per_page', 30);

        $query = Observation::forUser(auth()->id())
            ->select(ObservationSummary::COLUMNS)
            ->latest()
            ->orderByDesc('id');

        if ($activity) {
            $query->whereIn('status', ['processing', 'failed']);
        }

        // Search by title
        if (! $activity && $request->filled('q')) {
            $query->search($request->q);
        }

        // Filter by tag
        if (! $activity && $request->filled('tag')) {
            $query->withTag($request->tag);
        }

        // Get user's tags for filter
        $tags = Tag::forUser(auth()->id())->orderBy('name')->get();

        if ($viewMode === 'category') {
            return $this->indexCategory($request, $query, $tags, $perPage);
        }

        if ($viewMode === 'map') {
            return $this->indexMap($request, $query, $tags);
        }

        return $this->indexDate($request, $query, $tags, $perPage);
    }

    /**
     * Date view: cursor-paginated observations grouped by year/month.
     */
    private function indexDate(Request $request, $query, $tags, int $perPage)
    {
        $paginated = $query->cursorPaginate($perPage);
        $dateGroups = $this->buildDateGroups(collect($paginated->items()));
        $pagination = [
            'hasMore' => $paginated->hasMorePages(),
            'nextCursor' => $paginated->nextCursor()?->encode(),
        ];

        if ($request->wantsJson()) {
            return response()->json([
                'dateGroups' => $dateGroups,
                'pagination' => $pagination,
            ]);
        }

        return Inertia::render('Library', [
            'activityCount' => fn () => Observation::forUser(auth()->id())->whereIn('status', ['processing', 'failed'])->count(),
            'dateGroups' => $dateGroups,
            'pagination' => $pagination,
            'observations' => ['data' => []],
            'tags' => $tags,
            'filters' => $request->only(['q', 'tag', 'view', 'activity']),
            'viewMode' => 'date',
            'categories' => CategoryCatalog::forFrontend(),
        ]);
    }

    /**
     * Category view: grid (counts + previews) or detail (paginated observations).
     */
    private function indexCategory(Request $request, $query, $tags, int $perPage)
    {
        $categories = CategoryCatalog::forFrontend();
        $filters = $request->only(['q', 'tag', 'view', 'category']);

        // カテゴリ詳細: 特定カテゴリの観察をページネーション
        if ($request->filled('category')) {
            $query->forCategory($request->category);
            $paginated = $query->cursorPaginate($perPage);
            $pagination = [
                'hasMore' => $paginated->hasMorePages(),
                'nextCursor' => $paginated->nextCursor()?->encode(),
            ];

            if ($request->wantsJson()) {
                return response()->json([
                    'observations' => collect($paginated->items())->map(fn (Observation $observation) => ObservationSummary::from($observation))->values(),
                    'pagination' => $pagination,
                ]);
            }

            return Inertia::render('Library', [
                'activityCount' => fn () => Observation::forUser(auth()->id())->whereIn('status', ['processing', 'failed'])->count(),
                'observations' => ['data' => collect($paginated->items())->map(fn (Observation $observation) => ObservationSummary::from($observation))->values()],
                'pagination' => $pagination,
                'tags' => $tags,
                'filters' => $filters,
                'viewMode' => 'category',
                'categories' => $categories,
                'categoryCounts' => $this->buildCategoryCountsFromQuery($request),
            ]);
        }

        // カテゴリ一覧: 件数 + プレビュー3件
        $categoryCounts = $this->buildCategoryCountsFromQuery($request);
        $categoryPreviews = $this->buildCategoryPreviews($request, 3);

        return Inertia::render('Library', [
            'activityCount' => fn () => Observation::forUser(auth()->id())->whereIn('status', ['processing', 'failed'])->count(),
            'observations' => ['data' => []],
            'tags' => $tags,
            'filters' => $filters,
            'viewMode' => 'category',
            'categories' => $categories,
            'categoryCounts' => $categoryCounts,
            'categoryPreviews' => $categoryPreviews,
            'milestoneThresholds' => config('milestones.count_thresholds'),
        ]);
    }

    /**
     * Map view: all observations with location (no pagination).
     */
    private function indexMap(Request $request, $query, $tags)
    {
        $observations = $query->whereNotNull('latitude')
            ->whereNotNull('longitude')
            ->get();

        return Inertia::render('Library', [
            'activityCount' => fn () => Observation::forUser(auth()->id())->whereIn('status', ['processing', 'failed'])->count(),
            'observations' => ['data' => $observations->map(fn (Observation $observation) => ObservationSummary::from($observation))->values()],
            'tags' => $tags,
            'filters' => $request->only(['q', 'tag', 'view', 'activity']),
            'viewMode' => 'map',
            'categories' => CategoryCatalog::forFrontend(),
        ]);
    }

    /**
     * Build date groups from observations.
     */
    private function buildDateGroups($observations): array
    {
        $groups = [];
        foreach ($observations as $obs) {
            $date = $obs->created_at;
            $yearMonth = $date->format('Y-m');
            $label = $date->format('Y年n月');

            if (! isset($groups[$yearMonth])) {
                $groups[$yearMonth] = [
                    'yearMonth' => $yearMonth,
                    'label' => $label,
                    'observations' => [],
                ];
            }
            $groups[$yearMonth]['observations'][] = ObservationSummary::from($obs);
        }

        // Sort by date descending
        krsort($groups);

        return array_values($groups);
    }

    /**
     * Build category counts via GROUP BY query (lightweight).
     */
    private function buildCategoryCountsFromQuery(Request $request): array
    {
        $query = Observation::forUser(auth()->id());

        if ($request->filled('q')) {
            $query->search($request->q);
        }
        if ($request->filled('tag')) {
            $query->withTag($request->tag);
        }

        $raw = $query->whereNotNull('category')
            ->selectRaw('category as cat, count(*) as cnt')
            ->groupBy('cat')
            ->pluck('cnt', 'cat')
            ->toArray();

        $counts = [];
        foreach (config('categories') as $cat) {
            $counts[$cat['id']] = $raw[$cat['id']] ?? 0;
        }

        return $counts;
    }

    /**
     * Build category previews (N thumbnails per category, lightweight).
     */
    private function buildCategoryPreviews(Request $request, int $limit): array
    {
        $previews = [];
        foreach (config('categories') as $cat) {
            $query = Observation::forUser(auth()->id())
                ->select(ObservationSummary::COLUMNS)
                ->forCategory($cat['id'])
                ->latest()
                ->limit($limit);

            if ($request->filled('q')) {
                $query->search($request->q);
            }
            if ($request->filled('tag')) {
                $query->withTag($request->tag);
            }

            // サムネイル用の最小限データのみ返す
            $previews[$cat['id']] = $query->get()->map(fn ($obs) => [
                'id' => $obs->id,
                'thumb_url' => $obs->thumb_url,
                'status' => $obs->status,
                'title' => $obs->title,
                'category' => $obs->category,
            ])->values()->all();
        }

        return $previews;
    }

    /**
     * Store a newly created observation.
     */
    public function store(StoreObservationRequest $request)
    {
        $service = $request->filled('upload_id')
            ? app(ObservationUploadService::class)
            : $this->observationService;
        try {
            $observation = $service->createObservation(
                $request->user(),
                $request->file('image'),
                $request->validated('latitude'),
                $request->validated('longitude'),
                ...($request->filled('upload_id') ? [$request->validated('upload_id')] : [])
            );
        } catch (DecoderException) {
            throw ValidationException::withMessages(['image' => '画像を読み取れませんでした。別の画像を選択してください。']);
        }

        // Return JSON for API calls, redirect for Inertia
        if ($request->wantsJson()) {
            return response()->json(new ObservationResource($observation), 201);
        }

        return $this->redirectToObservation($observation);
    }

    public function uploadStatus(Request $request, string $uploadId)
    {
        $request->validate(['upload_owner_id' => ['required', 'integer']]);
        abort_unless((string) $request->input('upload_owner_id') === (string) $request->user()->id, 403);
        $receipt = DB::table('observation_uploads')
            ->where('user_id', $request->user()->id)->where('upload_id', strtolower($uploadId))->first();
        abort_unless($receipt, 404);
        abort_unless($receipt->observation_id, 410);
        $observation = Observation::forUser($request->user()->id)->find($receipt->observation_id);
        abort_unless($observation, 410);

        return response()->json($observation->only(['id', 'status', 'title']))
            ->header('Cache-Control', 'private, no-store');
    }

    /**
     * Serve thumbnails only after checking ownership, including cloud storage.
     */
    public function thumb(Observation $observation)
    {
        $this->authorize('view', $observation);

        if (! $observation->thumb_path) {
            abort(404);
        }

        $staged = str_starts_with($observation->thumb_path, 'local:');
        $path = $staged
            ? substr($observation->thumb_path, 6) : $observation->thumb_path;

        return $this->imageResponse($path, $staged ? 'local' : config('filesystems.default'));
    }

    public function image(Observation $observation, string $variant)
    {
        $this->authorize('view', $observation);
        $path = match ($variant) {
            'original' => $observation->original_path,
            'cropped' => $observation->cropped_path,
            default => null,
        };
        // Raw staging images may contain EXIF and must never be served.
        abort_if(! $path || str_starts_with($path, 'local:'), 404);

        return $this->imageResponse($path, config('filesystems.default'));
    }

    private function imageResponse(string $path, string $disk)
    {

        if (! Storage::disk($disk)->exists($path)) {
            abort(404);
        }

        return response(
            Storage::disk($disk)->get($path),
            200,
            ['Content-Type' => 'image/webp', 'Cache-Control' => 'private, no-store', 'X-Content-Type-Options' => 'nosniff']
        );
    }

    /**
     * Return lightweight status snapshots for visible library cards.
     */
    public function statuses(Request $request)
    {
        $ids = collect($request->input('ids', []))
            ->filter(fn ($id) => is_string($id) && $id !== '')
            ->unique()
            ->take(50)
            ->values();

        if ($ids->isEmpty()) {
            return response()->json(['observations' => []]);
        }

        $observations = Observation::forUser(auth()->id())
            ->whereIn('id', $ids)
            ->select(ObservationSummary::COLUMNS)
            ->get()
            ->map(fn (Observation $observation) => [
                'id' => $observation->id,
                'title' => $observation->title,
                'thumb_url' => $observation->thumb_url,
                'status' => $observation->status,
                'processing_type' => $observation->processing_type,
                'category' => $observation->category,
                'milestones' => $observation->milestones,
                'latitude' => $observation->latitude,
                'longitude' => $observation->longitude,
                'created_at' => $observation->created_at,
            ])
            ->values();

        return response()->json(['observations' => $observations]);
    }

    /**
     * Show progress for the document-owned upload queue.
     */
    public function uploadPending(): Response
    {
        return Inertia::render('Observations/UploadPending');
    }

    /**
     * Display the specified observation.
     */
    public function show(Observation $observation)
    {
        $this->authorize('view', $observation);

        Log::withContext([
            'observation_id' => $observation->id,
            'user_id' => auth()->id(),
        ]);

        $observation->load('tags');

        // Return JSON for API / SSE clients
        if (request()->wantsJson()) {
            return response()->json(new ObservationResource($observation));
        }

        return Inertia::render('Observations/Show', [
            'observation' => $observation,
            'categories' => CategoryCatalog::forFrontend(),
        ]);
    }

    /**
     * Stream observation status changes via Server-Sent Events.
     */
    public function stream(Observation $observation)
    {
        $this->authorize('view', $observation);

        return response()->stream(function () use ($observation) {
            $start = time();

            while (true) {
                if (connection_aborted()) {
                    break;
                }

                if (time() - $start > 90) {
                    echo "event: timeout\ndata: {}\n\n";
                    ob_flush();
                    flush();
                    break;
                }

                $obs = $observation->fresh();

                if ($obs->status === 'ready') {
                    echo "event: ready\ndata: {}\n\n";
                    ob_flush();
                    flush();
                    break;
                }

                if ($obs->status === 'failed') {
                    echo "event: failed\ndata: ".json_encode([
                        'error_message' => $obs->error_message,
                    ])."\n\n";
                    ob_flush();
                    flush();
                    break;
                }

                echo ": heartbeat\n\n";
                ob_flush();
                flush();

                usleep(500_000);
            }
        }, 200, [
            'Content-Type' => 'text/event-stream',
            'Cache-Control' => 'no-cache',
            'X-Accel-Buffering' => 'no',
            'Connection' => 'keep-alive',
        ]);
    }

    /**
     * Retry failed observation.
     */
    public function retry(Observation $observation)
    {
        $this->authorize('retry', $observation);

        $this->retryAction->execute($observation);

        if (request()->wantsJson()) {
            return response()->json([
                'id' => $observation->id,
                'status' => $observation->status,
            ], $observation->status === 'processing' ? 202 : 200);
        }

        return $this->redirectToObservation($observation);
    }

    private function redirectToObservation(Observation $observation): RedirectResponse
    {
        $returnTo = request()->input('return_to');
        $parameters = ['observation' => $observation];
        if (is_string($returnTo) && preg_match('~^/(library|dashboard)(\\?[^#]*)?$~D', $returnTo)) {
            $parameters['return_to'] = $returnTo;
        }

        return redirect()->route('observations.show', $parameters);
    }

    /**
     * Remove the specified observation.
     */
    public function destroy(Observation $observation)
    {
        $this->authorize('delete', $observation);

        $this->observationService->deleteObservation($observation);

        if (request()->wantsJson()) {
            return response()->json(null, 204);
        }

        return redirect()->route('library');
    }

    /**
     * Remove all observations for the user.
     */
    public function destroyAll(DestroyAllObservationsRequest $request)
    {
        $observations = Observation::forUser(auth()->id())->get();

        foreach ($observations as $observation) {
            $this->observationService->deleteObservation($observation);
        }

        if ($request->wantsJson()) {
            return response()->json(null, 204);
        }

        return redirect()->route('library');
    }

    /**
     * Update observation tags.
     */
    public function updateTags(UpdateObservationTagsRequest $request, Observation $observation)
    {
        $this->authorize('update', $observation);

        $this->updateTagsAction->execute($observation, $request->validated('tags') ?? []);

        if ($request->wantsJson()) {
            $observation->load('tags');

            return response()->json(['tags' => $observation->tags->pluck('name')]);
        }

        return back();
    }

    /**
     * Confirm a candidate card or manually correct the title.
     */
    public function updateTitle(UpdateObservationTitleRequest $request, Observation $observation)
    {
        $this->authorize('update', $observation);

        if ($observation->status !== 'ready') {
            abort(422, '分析が完了した記録だけ名前を変更できます。');
        }

        $validated = $request->validated();

        if (array_key_exists('candidate_index', $validated)) {
            $this->selectCandidateAction->execute($observation, (int) $validated['candidate_index']);
        } else {
            // 手動修正は名前だけを直す。確定済みの候補(説明・豆知識の出どころ)は維持する
            $observation->update(['title' => $validated['title']]);
        }

        if ($request->wantsJson()) {
            return response()->json([
                'title' => $observation->title,
                'selected_candidate_index' => $observation->selected_candidate_index,
            ]);
        }

        return back();
    }

    /**
     * Correct an AI identification and regenerate all related encyclopedia content.
     */
    public function correct(CorrectObservationRequest $request, Observation $observation)
    {
        $this->authorize('update', $observation);

        if ($observation->status !== 'ready') {
            abort(422, '分析が完了した記録だけ判定を訂正できます。');
        }

        $this->startCorrectionAction->execute($observation, $request->validated('title'));

        if ($request->wantsJson()) {
            return response()->json([
                'id' => $observation->id,
                'status' => $observation->status,
                'processing_type' => 'correction',
                'title' => $observation->title,
            ], $observation->status === 'processing' ? 202 : 200);
        }

        return $this->redirectToObservation($observation);
    }

    /**
     * Keep a failed correction as a name-only encyclopedia entry.
     */
    public function keepCorrectionName(Observation $observation)
    {
        $this->authorize('update', $observation);

        if ($observation->status !== 'failed' || $observation->processing_type !== 'correction' || ! $observation->correction_name) {
            abort(422, '失敗した判定訂正だけ名前のみで保存できます。');
        }

        $observation->update([
            'status' => 'ready',
            'correction_name' => null,
            'processing_token' => null,
            'error_message' => null,
        ]);

        if (request()->wantsJson()) {
            return response()->json(new ObservationResource($observation->fresh()->load('tags')));
        }

        return $this->redirectToObservation($observation);
    }

    /**
     * Update observation category.
     */
    public function updateCategory(UpdateObservationCategoryRequest $request, Observation $observation)
    {
        $this->authorize('update', $observation);

        $observation->update($request->validated());

        if ($request->wantsJson()) {
            return response()->json(['category' => $observation->category]);
        }

        return back();
    }
}

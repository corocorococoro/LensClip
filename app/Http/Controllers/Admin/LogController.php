<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Validation\Rule;
use Inertia\Inertia;

class LogController extends Controller
{
    private const LEVELS = ['all', 'emergency', 'alert', 'critical', 'error', 'warning', 'notice', 'info', 'debug'];

    // Hide the entire entry when historical logs contain credentials or private content.
    private const PRIVATE_FIELDS = <<<'REGEX'
        /(?:api[_-]?key|token|secret|password|authorization|cookie|private_key|key|[?&]code
          |\b(?:name|title|summary|text|prompt|ai_json|original|thumb|original_path|thumb_path|latitude|longitude|inline_data))
          ["']?\s*[:=]|\bBearer\s+|BEGIN\sPRIVATE\sKEY/ix
        REGEX;

    /**
     * Display the log viewer.
     */
    public function index(Request $request)
    {
        $filters = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'],
            'level' => ['string', Rule::in(self::LEVELS)],
            'page' => ['integer', 'min:1', 'max:2147483647'],
        ]);
        $level = $filters['level'] ?? 'all';
        $date = $filters['date'] ?? now()->format('Y-m-d');
        $page = (int) ($filters['page'] ?? 1);
        $perPage = 50;

        $logs = $this->parseLogs($date, $level, $page, $perPage);

        return Inertia::render('Admin/Logs', [
            'logs' => $logs['entries'],
            'pagination' => [
                'current_page' => $page,
                'has_more' => $logs['hasMore'],
                'total' => $logs['total'],
            ],
            'filters' => [
                'level' => $level,
                'date' => $date,
            ],
            'levels' => self::LEVELS,
        ]);
    }

    /**
     * Parse log file for the given date.
     */
    protected function parseLogs(string $date, string $level, int $page, int $perPage): array
    {
        $logPath = storage_path("logs/laravel-{$date}.log");

        if (! File::exists($logPath)) {
            // Try the default laravel.log
            $logPath = storage_path('logs/laravel.log');
        }

        if (! File::exists($logPath)) {
            return ['entries' => [], 'hasMore' => false, 'total' => 0];
        }

        $content = File::get($logPath);
        $entries = $this->parseLogContent($content);

        // Filter by level
        if ($level !== 'all') {
            $entries = array_filter(
                $entries,
                fn ($entry) => strtolower($entry['level']) === strtolower($level)
            );
            $entries = array_values($entries);
        }

        // Sort by timestamp descending (newest first)
        usort($entries, fn ($a, $b) => strtotime($b['timestamp']) <=> strtotime($a['timestamp']));

        $total = count($entries);
        $offset = ($page - 1) * $perPage;
        $paginatedEntries = array_slice($entries, $offset, $perPage);

        return [
            'entries' => $paginatedEntries,
            'hasMore' => ($offset + $perPage) < $total,
            'total' => $total,
        ];
    }

    /**
     * Parse log file content into structured entries.
     */
    protected function parseLogContent(string $content): array
    {
        $pattern = '/\[(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2})?)\]\s+(\w+)\.(\w+):\s+(.*?)(?=\[\d{4}-\d{2}-\d{2}|\Z)/s';

        preg_match_all($pattern, $content, $matches, PREG_SET_ORDER);

        $entries = [];
        foreach ($matches as $match) {
            $message = $this->maskSensitiveData(trim($match[4]));

            // Split message and stack trace
            $parts = preg_split('/(\n\[stacktrace\]|\n#\d+\s)/', $message, 2);
            $mainMessage = trim($parts[0]);
            $stackTrace = isset($parts[1]) ? trim($parts[1]) : null;

            $entries[] = [
                'timestamp' => $match[1],
                'environment' => $match[2],
                'level' => $match[3],
                'message' => $mainMessage,
                'stack_trace' => $stackTrace,
            ];
        }

        return $entries;
    }

    /**
     * Mask sensitive data in log content.
     */
    protected function maskSensitiveData(string $content): string
    {
        if (preg_match(self::PRIVATE_FIELDS, $content) !== 0) {
            return '[MASKED]';
        }

        return preg_replace('/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i', '[EMAIL]', $content) ?? '[MASKED]';
    }
}

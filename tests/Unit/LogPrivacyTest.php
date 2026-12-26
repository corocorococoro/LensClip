<?php

namespace Tests\Unit;

use App\Http\Controllers\Admin\LogController;
use PHPUnit\Framework\TestCase;

class LogPrivacyTest extends TestCase
{
    public function test_private_content_is_hidden_in_messages_and_traces(): void
    {
        $controller = new class extends LogController
        {
            public function parse(string $content): array
            {
                return $this->parseLogContent($content);
            }
        };

        $entries = $controller->parse(implode("\n", [
            '[2026-01-01 00:00:00] local.INFO: Sent to test@example.com {"user_id":42}',
            '[2026-01-01 00:00:01] local.INFO: Completed {"title":"private generated title"}',
            '[2026-01-01 00:00:02] local.ERROR: Request failed',
            '[stacktrace]',
            'Authorization: Bearer private-token',
            '[2026-01-01 00:00:03] local.ERROR: x-goog-api-key: private-key',
            '[2026-01-01 00:00:04] local.ERROR: {"password":"private phrase"}',
        ]));

        $this->assertCount(5, $entries);
        $this->assertSame('Sent to [EMAIL] {"user_id":42}', $entries[0]['message']);
        $this->assertStringNotContainsString('private', json_encode($entries, JSON_THROW_ON_ERROR));
        $this->assertNull($entries[2]['stack_trace']);
    }
}

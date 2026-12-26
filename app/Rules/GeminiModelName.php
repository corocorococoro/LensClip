<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;

class GeminiModelName implements ValidationRule
{
    public static function isValid(mixed $value): bool
    {
        return is_string($value) && preg_match('/^gemini-[a-z0-9][a-z0-9._-]{0,127}$/D', $value) === 1;
    }

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        if (! self::isValid($value)) {
            $fail('Geminiモデル名は gemini- で始まる英数字・ドット・ハイフン・アンダースコアのみ指定できます。');
        }
    }
}

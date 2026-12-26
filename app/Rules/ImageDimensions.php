<?php

namespace App\Rules;

use Closure;
use Illuminate\Contracts\Validation\ValidationRule;
use Illuminate\Http\UploadedFile;

class ImageDimensions implements ValidationRule
{
    // Bound GD's decoded raster and rotation buffer before reading pixel data.
    private const MAX_PIXELS = 16_777_216;

    private const MAX_EDGE = 8192;

    public function validate(string $attribute, mixed $value, Closure $fail): void
    {
        $size = $value instanceof UploadedFile ? @getimagesize($value->getPathname()) : false;
        if (! $size || $size[0] < 1 || $size[1] < 1) {
            $fail('画像のサイズを確認できませんでした。');

            return;
        }

        if (max($size[0], $size[1]) > self::MAX_EDGE || $size[0] * $size[1] > self::MAX_PIXELS) {
            $fail('画像の解像度が高すぎます。画像を縮小してからもう一度お試しください。');
        }
    }
}

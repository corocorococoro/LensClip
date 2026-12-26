<?php

namespace App\Support;

final class ExifGps
{
    public static function coordinates(array $exif): array
    {
        $latitude = self::convertGpsToDecimal($exif['GPSLatitude'] ?? null, $exif['GPSLatitudeRef'] ?? null, 'N', 'S', 90);
        $longitude = self::convertGpsToDecimal($exif['GPSLongitude'] ?? null, $exif['GPSLongitudeRef'] ?? null, 'E', 'W', 180);
        if ($latitude === null || $longitude === null) {
            return [];
        }

        return ['latitude' => $latitude, 'longitude' => $longitude];
    }

    /**
     * Convert GPS coordinates from EXIF format to decimal degrees.
     */
    private static function convertGpsToDecimal(mixed $coords, mixed $ref, string $positive, string $negative, int $limit): ?float
    {
        if (! is_array($coords) || ! array_is_list($coords) || count($coords) !== 3
            || ! is_string($ref) || ! in_array(strtoupper($ref), [$positive, $negative], true)) {
            return null;
        }

        $degrees = self::evalFraction($coords[0]);
        $minutes = self::evalFraction($coords[1]);
        $seconds = self::evalFraction($coords[2]);

        if ($degrees === null || $minutes === null || $seconds === null
            || $degrees < 0 || $minutes < 0 || $minutes >= 60 || $seconds < 0 || $seconds >= 60) {
            return null;
        }

        $decimal = $degrees + ($minutes / 60) + ($seconds / 3600);

        if (! is_finite($decimal) || $decimal > $limit) {
            return null;
        }
        if (strtoupper($ref) === $negative) {
            $decimal *= -1;
        }

        return round($decimal, 7);
    }

    /**
     * Evaluate a fraction string (e.g., "35/1") to float.
     */
    private static function evalFraction(mixed $fraction): ?float
    {
        if (! is_string($fraction) && ! is_numeric($fraction)) {
            return null;
        }

        $parts = explode('/', $fraction);

        if (count($parts) === 2 && is_numeric($parts[0]) && is_numeric($parts[1]) && $parts[1] != 0) {
            return (float) $parts[0] / (float) $parts[1];
        }

        if (is_numeric($fraction)) {
            return (float) $fraction;
        }

        return null;
    }
}

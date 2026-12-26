<?php

namespace Tests\Unit;

use App\Support\ExifGps;
use PHPUnit\Framework\TestCase;

class ExifGpsTest extends TestCase
{
    public function test_coordinates_require_valid_components_and_both_directions(): void
    {
        $exif = [
            'GPSLatitude' => ['35/1', '30/1', '0/1'],
            'GPSLatitudeRef' => 'S',
            'GPSLongitude' => ['139/1', '45/1', '0/1'],
            'GPSLongitudeRef' => 'W',
        ];
        $this->assertSame(['latitude' => -35.5, 'longitude' => -139.75], ExifGps::coordinates($exif));

        foreach ([
            ['GPSLatitudeRef' => null],
            ['GPSLongitudeRef' => 'N'],
            ['GPSLatitude' => ['90/1', '1/1', '0/1']],
            ['GPSLongitude' => ['139/1', '60/1', '0/1']],
            ['GPSLatitude' => ['1/0', '0/1', '0/1']],
            ['GPSLatitude' => [[], '0/1', '0/1']],
        ] as $invalid) {
            $this->assertSame([], ExifGps::coordinates($invalid + $exif));
        }
    }
}

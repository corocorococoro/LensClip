<?php

namespace App\Services;

use App\Jobs\AnalyzeObservationJob;
use App\Models\Observation;
use App\Models\Tag;
use App\Models\User;
use App\Support\DispatchObservationJob;
use App\Support\ExifGps;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Intervention\Image\Drivers\Gd\Driver;
use Intervention\Image\ImageManager;

class ObservationService
{
    /**
     * Create a new observation with image processing.
     */
    public function createObservation(
        User $user,
        UploadedFile $file,
        ?float $latitude = null,
        ?float $longitude = null
    ): Observation {
        $observation = $this->stageObservation($user, $file, $latitude, $longitude);
        app(DispatchObservationJob::class)->execute(new AnalyzeObservationJob($observation->id, $observation->processing_token));

        return $observation->refresh();
    }

    /** Stage files and create a record; the caller dispatches after committing. */
    public function stageObservation(User $user, UploadedFile $file, ?float $latitude = null, ?float $longitude = null): Observation
    {
        $tempPath = $file->getPathname();

        // Extract GPS from EXIF before processing (WebP will strip EXIF)
        $gps = $this->extractGpsFromExif($tempPath);

        // Use EXIF GPS if available, otherwise fall back to provided coordinates
        // (browsers often strip EXIF for privacy, so we accept coordinates from frontend)
        $finalLatitude = $gps['latitude'] ?? $latitude;
        $finalLongitude = $gps['longitude'] ?? $longitude;

        // Keep staging separate from normalized final files, even when both disks are local.
        $hashName = Str::random(40);
        $originalPath = "pending/observations/{$hashName}.webp";
        $thumbPath = "pending/observations/{$hashName}_thumb.webp";

        try {
            // Save raw uploaded bytes directly — skip re-encoding here.
            // The job will orient/resize/encode before uploading to GCS.
            // This removes the heaviest CPU work (~200–500 ms) from the request path.
            if (! Storage::disk('local')->put($originalPath, file_get_contents($tempPath))) {
                throw new \RuntimeException('Could not stage the uploaded image.');
            }

            // Generate thumbnail synchronously (fast ~50–100 ms) so the Processing page
            // can display the photo immediately via the /observations/{id}/thumb route.
            $manager = new ImageManager(new Driver, decodeAnimation: false);
            $image = $manager->read($tempPath);
            $image->orient();
            $image->scaleDown(width: 300);
            if (! Storage::disk('local')->put($thumbPath, (string) $image->toWebp(quality: 70))) {
                throw new \RuntimeException('Could not stage the thumbnail.');
            }
            unset($image);

            // Create Observation with processing status.
            // Paths are prefixed with "local:" so the model knows they haven't been uploaded to GCS yet.
            $token = (string) Str::uuid();
            $observation = Observation::create([
                'user_id' => $user->id,
                'status' => 'processing',
                'processing_token' => $token,
                'original_path' => 'local:'.$originalPath,
                'thumb_path' => 'local:'.$thumbPath,
                'latitude' => $finalLatitude,
                'longitude' => $finalLongitude,
            ]);
        } catch (\Throwable $exception) {
            Storage::disk('local')->delete([$originalPath, $thumbPath]);
            throw $exception;
        }

        Log::withContext([
            'observation_id' => $observation->id,
            'user_id' => $user->id,
        ]);

        Log::info('Observation created, dispatching analysis job');

        return $observation;
    }

    /**
     * Extract GPS coordinates from EXIF data.
     */
    protected function extractGpsFromExif(string $imagePath): array
    {
        try {
            $exif = @exif_read_data($imagePath);

            return is_array($exif) ? ExifGps::coordinates($exif) : [];
        } catch (\Exception $e) {
            Log::debug('Failed to extract GPS from EXIF', ['exception' => $e::class]);

            return [];
        }
    }

    /**
     * Delete an observation and its associated files.
     * Also removes orphan tags (tags with no other observations).
     */
    public function deleteObservation(Observation $observation): void
    {
        // Get tag ids before detaching/deleting
        $tagIds = $observation->tags()->pluck('tags.id')->toArray();

        // Delete files — split local vs GCS paths
        $allPaths = array_filter([
            $observation->original_path,
            $observation->cropped_path,
            $observation->thumb_path,
        ]);

        $localPaths = [];
        $gcsPaths = [];

        foreach ($allPaths as $path) {
            if (str_starts_with($path, 'local:')) {
                $localPaths[] = substr($path, 6);
            } else {
                $gcsPaths[] = $path;
            }
        }

        if (! empty($localPaths)) {
            Storage::disk('local')->delete($localPaths);
        }

        if (! empty($gcsPaths)) {
            Storage::disk()->delete($gcsPaths);
        }

        $observation->delete();

        Tag::deleteUnusedForUser($observation->user_id, $tagIds);
    }
}

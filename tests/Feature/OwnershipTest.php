<?php

namespace Tests\Feature;

use App\Models\Observation;
use App\Models\Tag;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Storage;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class OwnershipTest extends TestCase
{
    use RefreshDatabase;

    public function test_missing_ids_never_grant_ownership(): void
    {
        $user = new User;
        $observation = new Observation(['status' => 'failed']);

        foreach (['view', 'update', 'delete', 'restore', 'forceDelete', 'retry'] as $ability) {
            $this->assertFalse($user->can($ability, $observation), $ability);
        }
        $this->assertFalse($user->can('delete', new Tag));
    }

    public function test_only_the_owner_can_delete_a_tag(): void
    {
        $owner = User::factory()->create();
        $other = User::factory()->create(['role' => User::ROLE_ADMIN]);
        $tag = Tag::create(['user_id' => $owner->id, 'name' => 'Flower']);
        $url = route('tags.destroy', $tag);

        $this->deleteJson($url)->assertUnauthorized();
        $this->actingAs($other)->deleteJson($url)->assertForbidden();
        $this->assertModelExists($tag);
        $this->actingAs($owner)->deleteJson($url)->assertNoContent();
        $this->assertModelMissing($tag);
    }

    public static function cleanupOperations(): array
    {
        return [
            'remove tags' => [false],
            'delete observation' => [true],
        ];
    }

    #[DataProvider('cleanupOperations')]
    public function test_cleanup_only_deletes_unused_tags_owned_by_the_observation_owner(bool $delete): void
    {
        Storage::fake();
        $owner = User::factory()->create();
        $observation = Observation::factory()->for($owner)->create();
        $own = Tag::create(['user_id' => $owner->id, 'name' => 'Flower']);
        $other = Tag::create(['user_id' => User::factory()->create()->id, 'name' => 'Flower']);
        $global = Tag::create(['user_id' => null, 'name' => 'Global']);
        $observation->tags()->attach([$own->id, $other->id, $global->id]);

        $this->actingAs($owner);
        if ($delete) {
            $this->deleteJson(route('observations.destroy', $observation))->assertNoContent();
        } else {
            $this->patchJson(route('observations.updateTags', $observation), ['tags' => []])->assertOk();
        }

        $this->assertModelMissing($own);
        $this->assertModelExists($other);
        $this->assertModelExists($global);
    }
}

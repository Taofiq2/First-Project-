import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  AssetProgressTracker,
  createEmptyManifest,
  hasValidModelExtension,
  hasValidTextureExtension,
  isRemoteUrl,
  normalizeAssetUrl,
  resolveCanonicalClipName,
  selectNpcVariation,
  sortLodLevels,
  validateAssetEntry,
  validateManifest,
} from './registry.ts';
import type { AssetManifest, NpcModelVariation } from './types.ts';

test('createEmptyManifest produces a valid Stage 1 manifest with zero unverified assets', () => {
  const manifest = createEmptyManifest();
  assert.equal(manifest.version, 1);
  assert.equal(manifest.basePath, '/assets');
  assert.equal(manifest.assets.length, 0);
  const res = validateManifest(manifest);
  assert.equal(res.valid, true);
  assert.deepEqual(res.errors, []);
});

test('public/assets/manifest.json exists, is valid JSON, and declares no nonexistent assets', () => {
  const manifestPath = resolve(process.cwd(), 'public/assets/manifest.json');
  const raw = readFileSync(manifestPath, 'utf8');
  const parsed = JSON.parse(raw) as AssetManifest;
  const res = validateManifest(parsed);
  assert.equal(res.valid, true, `manifest.json validation errors: ${res.errors.join('; ')}`);
  assert.equal(parsed.basePath, '/assets');
  assert.equal(parsed.assets.length, 0);
});

test('normalizeAssetUrl resolves local paths and rejects remote URLs or path traversal', () => {
  assert.equal(normalizeAssetUrl('characters/survivor.glb'), '/assets/characters/survivor.glb');
  assert.equal(normalizeAssetUrl('/assets/props//crate.gltf'), '/assets/props/crate.gltf');
  assert.equal(normalizeAssetUrl('trees\\pine.glb', '/assets/'), '/assets/trees/pine.glb');

  assert.equal(isRemoteUrl('https://example.com/a.glb'), true);
  assert.equal(isRemoteUrl('http://example.com/a.glb'), true);
  assert.equal(isRemoteUrl('data:image/png;base64,aaa'), true);
  assert.equal(isRemoteUrl('characters/a.glb'), false);

  assert.throws(() => normalizeAssetUrl(''), /empty/i);
  assert.throws(() => normalizeAssetUrl('https://cdn.example.com/model.glb'), /remote/i);
  assert.throws(() => normalizeAssetUrl('../secret/model.glb'), /traversal/i);
});

test('extension validators and validateAssetEntry enforce strict GLB/GLTF/texture rules', () => {
  assert.equal(hasValidModelExtension('survivor.glb'), true);
  assert.equal(hasValidModelExtension('hut.GLTF?v=2'), true);
  assert.equal(hasValidModelExtension('placeholder.png'), false);
  assert.equal(hasValidTextureExtension('bark_albedo.webp'), true);
  assert.equal(hasValidTextureExtension('model.glb'), false);

  const goodGlb = validateAssetEntry({
    id: 'pine_tree_lod0',
    category: 'vegetation',
    format: 'glb',
    url: 'vegetation/pine_lod0.glb',
    defaultScale: 1.0,
    lodLevels: [
      { distance: 0, assetId: 'pine_tree_lod0' },
      { distance: 35, assetId: 'pine_tree_lod1' },
    ],
  });
  assert.equal(goodGlb.valid, true);

  const badExt = validateAssetEntry({
    id: 'bad_model',
    category: 'characters',
    format: 'glb',
    url: 'characters/avatar.png',
  });
  assert.equal(badExt.valid, false);
  assert.ok(badExt.errors.some((e) => e.includes('.glb or .gltf')));

  const badId = validateAssetEntry({
    id: 'bad id with spaces',
    category: 'props',
    format: 'gltf',
    url: 'props/crate.gltf',
  });
  assert.equal(badId.valid, false);

  const badScale = validateAssetEntry({
    id: 'zero_scale',
    category: 'props',
    format: 'glb',
    url: 'props/barrel.glb',
    defaultScale: 0,
  });
  assert.equal(badScale.valid, false);
});

test('validateManifest catches duplicate asset IDs', () => {
  const manifest = createEmptyManifest();
  manifest.assets.push(
    { id: 'rock_a', category: 'environment', format: 'glb', url: 'environment/rock_a.glb' },
    { id: 'rock_a', category: 'environment', format: 'glb', url: 'environment/rock_a_v2.glb' }
  );
  const res = validateManifest(manifest);
  assert.equal(res.valid, false);
  assert.ok(res.errors.some((e) => e.includes('Duplicate asset id')));
});

test('sortLodLevels orders ascending and filters invalid distances', () => {
  const sorted = sortLodLevels([
    { distance: 80, assetId: 'lod2' },
    { distance: -5, assetId: 'bad' },
    { distance: Number.NaN, assetId: 'nan' },
    { distance: 0, assetId: 'lod0' },
    { distance: 32, assetId: 'lod1' },
  ]);
  assert.deepEqual(
    sorted.map((l) => l.assetId),
    ['lod0', 'lod1', 'lod2']
  );
});

test('resolveCanonicalClipName prefers exact matches then normalized substring matches', () => {
  const clips = ['Armature|Walk_Cycle', 'Idle_Neutral', 'run', 'Sprint_Forward'];
  assert.equal(resolveCanonicalClipName(clips, ['run', 'jog']), 'run');
  assert.equal(resolveCanonicalClipName(clips, ['idle_neutral']), 'Idle_Neutral');
  assert.equal(resolveCanonicalClipName(clips, ['walk']), 'Armature|Walk_Cycle');
  assert.equal(resolveCanonicalClipName(clips, ['swim', 'tread']), null);
});

test('selectNpcVariation deterministically maps faction/role/archetype with role fallback', () => {
  const variations: NpcModelVariation[] = [
    {
      id: 'haven_settler',
      role: 'settler',
      faction: 'haven',
      appearancePool: ['settler_a', 'settler_b'],
    },
    {
      id: 'syndicate_brute',
      role: 'enemy',
      faction: 'iron_syndicate',
      archetype: 'brute',
      appearancePool: ['brute_heavy'],
    },
  ];

  const first = selectNpcVariation(variations, 'npc_104', 'haven', 'settler');
  const second = selectNpcVariation(variations, 'npc_104', 'haven', 'settler');
  assert.ok(first);
  assert.deepEqual(first, second);
  assert.equal(first.variation.id, 'haven_settler');
  assert.ok(['settler_a', 'settler_b'].includes(first.appearanceId));

  // Archetype-specific match
  const brute = selectNpcVariation(variations, 'enemy_1', 'iron_syndicate', 'enemy', 'brute');
  assert.equal(brute?.appearanceId, 'brute_heavy');

  // Role fallback across factions when exact faction match is absent
  const fallback = selectNpcVariation(variations, 'npc_x', 'remnant', 'settler');
  assert.equal(fallback?.variation.id, 'haven_settler');

  // No match for missing role
  assert.equal(selectNpcVariation(variations, 'npc_y', 'haven', 'trader'), null);
});

test('AssetProgressTracker reports accurate lifecycle phases, ratios, and unsubscribes cleanly', () => {
  const tracker = new AssetProgressTracker();
  const seen: string[] = [];
  const off = tracker.onChange((p) => seen.push(`${p.phase}:${p.loaded}/${p.failed}/${p.total}`));

  assert.equal(tracker.snapshot().phase, 'idle');
  assert.equal(tracker.snapshot().ratio, 1);

  tracker.begin('/assets/characters/a.glb');
  tracker.begin('/assets/props/b.glb');
  assert.equal(tracker.snapshot().phase, 'loading');
  assert.equal(tracker.snapshot().inFlight, 2);
  assert.equal(tracker.snapshot().ratio, 0);

  tracker.succeed('/assets/characters/a.glb');
  assert.equal(tracker.snapshot().ratio, 0.5);
  assert.equal(tracker.snapshot().phase, 'loading');

  tracker.fail('/assets/props/b.glb');
  assert.equal(tracker.snapshot().phase, 'complete');
  assert.equal(tracker.snapshot().loaded, 1);
  assert.equal(tracker.snapshot().failed, 1);
  assert.equal(tracker.snapshot().ratio, 1);

  off();
  const countBeforeReset = seen.length;
  tracker.reset();
  assert.equal(seen.length, countBeforeReset);
  assert.equal(tracker.snapshot().phase, 'idle');
  assert.equal(tracker.snapshot().total, 0);
});

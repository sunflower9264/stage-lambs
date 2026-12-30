const CACHE_NAME = 'stage-lambs-cache-v4';
const CORE_ASSETS = [
  './',
  './manifest.webmanifest',
  './src/styles.css',
  './src/main.js',
  './src/ui/AppUI.js',
  './src/game/core/skills.js',
  './src/game/core/waves.js',
  './src/game/core/patterns.js',
  './src/game/core/level.js',
  './src/game/core/GameSession.js',
  './src/game/core/GameController.js',
  './src/game/render/GameScene.js',
  './src/game/render/renderCatalog.js',
  './src/game/render/spriteManifest.js',
  './src/game/render/BoardView.js',
  './src/game/render/BoardInput.js',
  './src/game/render/cinemaFilter.js',
  './src/game/render/effects.js',
  './src/game/render/views.js',
  './src/game/audio/AudioEngine.js',
  './art/bg/stage-bg.webp',
  './art/ui/board-frame.webp',
  './art/ui/slot-hole.webp',
  './art/ui/hud-wave-panel.webp',
  './art/ui/hud-score-panel.webp',
  './art/ui/charge-bar-frame.webp',
  './art/ui/start-panel.webp',
  './art/ui/toast-banner.webp',
  './art/ui/modal-panel.webp',
  './art/ui/btn-primary.webp',
  './art/ui/btn-primary-pressed.webp',
  './art/ui/heart-full.webp',
  './art/ui/heart-empty.webp',
  './art/ui/shield-badge.webp',
  './art/ui/loading-crest.webp',
  './art/ui/rank-badges.webp',
  './art/sprites/target-sheep-idle.webp',
  './art/sprites/target-sheep-action.webp',
  './art/sprites/golden-sheep-idle.webp',
  './art/sprites/armor-sheep-intact.webp',
  './art/sprites/armor-sheep-cracked.webp',
  './art/sprites/hazard-bomb-sheep-idle.webp',
  './art/sprites/skill-freeze.webp',
  './art/sprites/skill-vortex.webp',
  './art/sprites/skill-magnet.webp',
  './art/sprites/skill-rush.webp',
  './art/sprites/skill-guard.webp',
  './art/sprites/skill-cannon.webp',
  './art/icon-192.png',
  './art/icon-512.png',
  './audio/stage-lambs-bgm.wav',
  './audio/tap.wav',
  './audio/correct-pop-1.wav',
  './audio/correct-pop-2.wav',
  './audio/correct-pop-3.wav',
  './audio/wrong-wobble.wav',
  './audio/bomb-boom.wav',
  './audio/level-up.wav',
  './audio/frenzy-start.wav',
  './audio/counter-parry.wav',
  './audio/monster-attack.wav',
  './audio/shield-crack.wav',
  './audio/item-vortex.wav',
  './audio/item-freeze.wav',
  './audio/item-rainbow.wav',
  './audio/item-cannon.wav',
  './audio/gimmick-crit.wav',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => Promise.all(CORE_ASSETS.map((asset) => cache.add(asset).catch(() => undefined))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET' || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then((cached) => {
      if (cached) return cached;
      return fetch(event.request)
        .then((response) => {
          if (!response || response.status !== 200 || response.type !== 'basic') return response;
          const copy = response.clone();
          event.waitUntil(
            caches.open(CACHE_NAME)
              .then((cache) => cache.put(event.request, copy))
              .catch(() => undefined),
          );
          return response;
        })
        .catch(() => (
          event.request.mode === 'navigate'
            ? caches.match('./')
            : caches.match(event.request, { ignoreSearch: true })
        ));
    }),
  );
});

<template>
  <div class="dune-backdrop" :data-night="preferences.theme === 'dark' ? '' : undefined" aria-hidden="true">
    <div class="night-sky" />
    <div class="starfield">
      <img class="stars stars--first" src="/assets/landscape/stars-1.webp" alt="" />
      <img class="stars stars--second" src="/assets/landscape/stars-2.webp" alt="" />
    </div>
    <div class="sun-path"><img class="sun" src="/assets/landscape/sun.webp" alt="" /></div>
    <div class="moon-path"><img class="moon" src="/assets/landscape/moon.webp" alt="" /></div>
    <div class="terrain">
      <img class="terrain__day" src="/assets/landscape/dunes-day.webp" alt="" />
      <img class="terrain__night" src="/assets/landscape/dunes-night.webp" alt="" />
    </div>
  </div>
</template>

<script setup>
import { preferences } from '../state/preferences.js';
</script>

<style scoped>
.dune-backdrop {
  --crossfade: 1.3s;
  --travel: 1.45s;
  --arrive: .35s;
  --set-depth: 63vh;
  --arc: cubic-bezier(.37, .03, .28, 1);
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  overflow: hidden;
  isolation: isolate;
  background: #f3f1e7 url('/assets/landscape/sky-day.webp') center / 100% 100% no-repeat;
}

.night-sky {
  position: absolute;
  inset: 0;
  background: #1d2620 url('/assets/landscape/sky-night.webp') center / 100% 100% no-repeat;
  opacity: 0;
  transition: opacity var(--crossfade) ease-in-out;
}

.starfield {
  position: absolute;
  top: 2%;
  right: -2%;
  width: 62%;
  height: 56%;
  opacity: 0;
  transition: opacity .65s ease-out;
}

.stars {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.stars--first { opacity: .83; }
.stars--second { opacity: .62; }
[data-night] .starfield { opacity: 1; transition-duration: 1.2s; transition-delay: .3s; }
[data-night] .stars--first { animation: twinkle 6.1s ease-in-out infinite alternate; }
[data-night] .stars--second { animation: twinkle 8.3s -4s ease-in-out infinite alternate-reverse; }
@keyframes twinkle { from { opacity: .48; } to { opacity: .92; } }

.sun-path, .moon-path {
  position: absolute;
  transition: transform var(--travel) var(--arc);
}

.sun-path {
  top: 10.4%;
  right: 0;
  width: clamp(102px, 10.6vw, 215px);
  transition-delay: var(--arrive);
}

.moon-path {
  top: 13%;
  right: 7.5%;
  width: clamp(65px, 6.7vw, 116px);
  transform: translateY(var(--set-depth));
}

.moon, .sun {
  display: block;
  width: 100%;
  height: auto;
  transition: transform var(--travel) ease-out;
}

.sun { transition-delay: var(--arrive); }
.moon { transform: translateX(-8vw) rotate(-18deg); mix-blend-mode: screen; }
[data-night] .sun-path { transform: translateY(var(--set-depth)); transition-delay: 0s; }
[data-night] .sun { transform: translateX(13%); transition-delay: 0s; }
[data-night] .moon-path, [data-night] .moon { transform: none; transition-delay: var(--arrive); }

.terrain {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 55%;
  height: 57%;
  isolation: isolate;
  /* Feather the visible frame, including when cover crops the source image. */
  mask-image: linear-gradient(to right, transparent, rgb(0 0 0 / .07) 6%,
    rgb(0 0 0 / .5) 17%, rgb(0 0 0 / .94) 29%, black 36%);
}

.terrain img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: right top;
  mix-blend-mode: plus-lighter;
  transition: opacity var(--crossfade) ease-in-out;
}

.terrain__night, [data-night] .terrain__day { opacity: 0; }
[data-night] .night-sky, [data-night] .terrain__night { opacity: 1; }

@media (max-width: 760px) {
  .dune-backdrop { --set-depth: 76vh; }
  .terrain { width: 77%; height: 43%; }
  .moon-path { right: 6%; }
  .starfield { width: 82%; }
}

@media (max-width: 580px) {
  .terrain { right: -7%; width: 108%; height: 32%; }
  .sun-path { top: 13%; width: 84px; }
  .moon-path { top: 13.5%; right: 5.5%; width: 54px; }
  .starfield { top: 5%; width: 83%; height: 41%; }
}

@media (prefers-reduced-motion: reduce) {
  .dune-backdrop *, .dune-backdrop[data-night] * { animation: none; transition: none; }
}
</style>

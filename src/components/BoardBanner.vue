<template>
  <header class="board-banner">
    <slot />
    <img class="board-art" :src="base + 'assets/images/esp32-board.svg'" width="432" height="282" alt="" />
  </header>
</template>

<script setup lang="ts">
const base = import.meta.env.BASE_URL;
</script>

<style scoped>
.board-banner {
  --base: #0a2039;
  --glow: #066daa60;
  --circuit: url('/assets/images/about_back_dark.png');
  background: radial-gradient(ellipse 38% 100% at 78% 48%, var(--glow), transparent),
    linear-gradient(90deg, var(--base) 39%, transparent 86%),
    var(--circuit) 165% center / 77% auto no-repeat, var(--base);
  color: #f3f9ff;
  border: 1px solid #65bdff40;
  border-radius: 14px;
  display: grid;
  grid-template-columns: 58% 42%;
  align-items: center;
  overflow: hidden;
}

.v-theme--light .board-banner {
  --base: #edf6ff;
  --glow: #55bcff2e;
  --circuit: url('/assets/images/about_back_light.png');
  color: #102d4a;
  border-color: #b7d5ed;
}

.board-art {
  justify-self: center;
  width: 97%;
  height: auto;
  max-width: 380px;
  margin-inline-end: 7%;
  filter: drop-shadow(0 10px 7px #020b1870);
}

@container (max-width: 740px) {
  .board-banner { grid-template-columns: 62% 38%; }
}

@container (max-width: 570px) {
  .board-banner {
    grid-template-columns: 1fr;
    text-align: center;
    background: radial-gradient(ellipse 65% 40% at 50% 20%, var(--glow), transparent),
      linear-gradient(0deg, var(--base) 53%, transparent 100%),
      var(--circuit) center 98% / cover no-repeat, var(--base);
  }
  .board-art { grid-row: 1; width: min(52%, 204px); margin: 6px auto 0; }
}
</style>

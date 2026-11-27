<template>
  <section class="poster-row" :aria-labelledby="`${uid}-heading`">
    <h3 :id="`${uid}-heading`" class="row-title">{{ title }}</h3>
    <ul v-if="items.length" class="posters">
      <li v-for="item in items" :key="item.key" class="poster">
        <component
          :is="item.href ? 'a' : 'div'"
          class="poster-link"
          :href="item.href || undefined"
          :target="item.href ? '_blank' : undefined"
          :rel="item.href ? 'noreferrer noopener' : undefined"
        >
          <Artwork :src="item.art" />
          <span class="poster-title">{{ item.title }}</span>
          <span v-if="item.subtitle" class="poster-sub">{{ item.subtitle }}</span>
          <span v-if="item.when" class="poster-when">{{ item.when }}</span>
        </component>
      </li>
    </ul>
    <p v-else class="muted empty">{{ emptyText }}</p>
  </section>
</template>

<script setup>
import { useId } from "vue";
import Artwork from "./Artwork.vue";

defineProps({
  title: { type: String, required: true },
  // [{ key, title, subtitle, when, art, href }]
  items: { type: Array, required: true },
  emptyText: { type: String, default: "Nothing here." }
});

const uid = useId();
</script>

<style scoped>
.row-title {
  margin-bottom: var(--space-2);
  font-size: var(--text-sm);
  font-weight: 500;
}

.posters {
  display: grid;
  grid-auto-flow: column;
  /* Five slots per row however many items there are, so posters stay one size. */
  grid-auto-columns: minmax(96px, calc((100% - 4 * var(--space-3)) / 5));
  gap: var(--space-3);
  margin: 0;
  padding: 0 0 var(--space-1);
  list-style: none;
  overflow-x: auto;
  scroll-snap-type: x proximity;
  scrollbar-width: thin;
}

.poster {
  min-width: 0;
  scroll-snap-align: start;
}

.poster-link {
  display: flex;
  flex-direction: column;
  gap: 2px;
  color: inherit;
  text-decoration: none;
}

.poster-link :deep(.artwork) {
  margin-bottom: 6px;
  border: 1px solid var(--border);
  transition: border-color var(--transition);
}

a.poster-link:hover :deep(.artwork),
a.poster-link:focus-visible :deep(.artwork) {
  border-color: var(--accent);
}

.poster-title {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-weight: 500;
  line-height: 1.3;
}

.poster-sub,
.poster-when {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--text-xs);
}

.poster-sub {
  color: var(--muted);
}

.poster-when {
  color: var(--accent);
}

.empty {
  padding: var(--space-2) 0;
}

@media (max-width: 767px) {
  .posters {
    grid-auto-columns: 104px;
  }
}
</style>

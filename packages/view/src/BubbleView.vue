<script setup lang="ts">
import type { WeightedItem } from "@bubbles/core";

defineProps<{
  items: WeightedItem[];
  width?: number;
  height?: number;
}>();
</script>

<template>
  <div data-testid="bubble-view-stub">Not implemented</div>
</template>

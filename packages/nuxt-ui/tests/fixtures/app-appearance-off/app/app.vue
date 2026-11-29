<script setup lang="ts">
// The app owns the document: the layer must leave these alone.
useHead({ htmlAttrs: { class: "dark", "data-accent": "custom" } });
</script>

<template>
  <NuxtPage />
</template>

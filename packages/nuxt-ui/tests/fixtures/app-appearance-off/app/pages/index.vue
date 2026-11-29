<script setup lang="ts">
// Records what the app sees when it calls the composable with appearance off.
function messageOf(action: () => void): string {
  try {
    action();
    return "none";
  } catch (error) {
    return (error as Error).message;
  }
}

const appearanceError = messageOf(() => useAppearance());
const syncError = messageOf(() =>
  defineAppearanceSync({ load: async () => null, save: async () => undefined }),
);
const { services, isHydrated } = useConsent();
</script>

<template>
  <div>
    <p id="appearance-error">{{ appearanceError }}</p>
    <p id="sync-error">{{ syncError }}</p>
    <p id="consent">{{ services.join(",") }} {{ isHydrated }}</p>
  </div>
</template>

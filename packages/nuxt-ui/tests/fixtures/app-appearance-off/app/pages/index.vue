<script setup lang="ts">
// Records what the app sees when it calls the composable with appearance off.
let appearanceError = "none";
try {
  useAppearance();
} catch (error) {
  appearanceError = (error as Error).message;
}
const { services, isHydrated } = useConsent();
</script>

<template>
  <div>
    <p id="appearance-error">{{ appearanceError }}</p>
    <p id="consent">{{ services.join(",") }} {{ isHydrated }}</p>
  </div>
</template>

<script setup lang="ts">
import type {
  ButtonSize,
  ButtonVariant,
  ModalCloseReason,
  ModalSize,
} from "../../../shared/lib/ui-types.ts";

const BUTTON_VARIANTS: readonly ButtonVariant[] = [
  "default",
  "accent",
  "ghost",
  "danger",
];
const BUTTON_SIZES: readonly ButtonSize[] = ["sm", "md", "lg"];
const MODAL_SIZES: readonly ModalSize[] = ["sm", "md", "lg"];
const THEMES = ["light", "dark", "system"] as const;

const { theme, resolvedTheme, accent, accents, setTheme, setAccent } =
  useAppearance();
const { services } = useConsent();

const isLoading = ref(false);
const name = ref("");
const email = ref("");
const quantity = ref<string | number>("");
const notes = ref("");
const plan = ref("free");

const openModalSize = ref<ModalSize | null>(null);
const isLockedOpen = ref(false);
const isOuterOpen = ref(false);
const isInnerOpen = ref(false);
const lastCloseReason = ref<ModalCloseReason | null>(null);

function recordClose(reason: ModalCloseReason): void {
  lastCloseReason.value = reason;
}

function closeSizedModal(): void {
  openModalSize.value = null;
}

useHead({ title: "@neon-pixels/nuxt-ui playground" });
</script>

<template>
  <div class="playground">
    <header class="playground__header">
      <h1>@neon-pixels/nuxt-ui</h1>
      <div class="playground__controls">
        <fieldset>
          <legend>Theme ({{ resolvedTheme }})</legend>
          <ul class="playground__row">
            <li v-for="option in THEMES" :key="option">
              <UiButton
                size="sm"
                :variant="theme === option ? 'accent' : 'default'"
                @click="setTheme(option)"
              >
                {{ option }}
              </UiButton>
            </li>
          </ul>
        </fieldset>
        <fieldset>
          <legend>Accent</legend>
          <ul class="playground__row">
            <li v-for="option in accents" :key="option">
              <UiButton
                size="sm"
                :variant="accent === option ? 'accent' : 'default'"
                @click="setAccent(option)"
              >
                {{ option }}
              </UiButton>
            </li>
          </ul>
        </fieldset>
      </div>
    </header>

    <main class="playground__main">
      <section aria-labelledby="buttons-heading">
        <h2 id="buttons-heading">UiButton</h2>
        <ul
          v-for="size in BUTTON_SIZES"
          :key="size"
          class="playground__row"
          :aria-label="`Size ${size}`"
        >
          <li v-for="variant in BUTTON_VARIANTS" :key="variant">
            <UiButton :variant="variant" :size="size">
              {{ variant }} {{ size }}
            </UiButton>
          </li>
        </ul>
        <ul class="playground__row" aria-label="States">
          <li><UiButton disabled>Disabled</UiButton></li>
          <li><UiButton :loading="isLoading">Save changes</UiButton></li>
          <li>
            <UiButton variant="ghost" @click="isLoading = !isLoading">
              Toggle loading
            </UiButton>
          </li>
          <li><UiButton to="/">Link to this page</UiButton></li>
          <li><UiButton to="/" disabled>Disabled link</UiButton></li>
        </ul>
        <UiButton variant="accent" block>Block</UiButton>
      </section>

      <section aria-labelledby="fields-heading">
        <h2 id="fields-heading">UiInput, UiTextarea, UiField</h2>
        <form class="playground__stack" @submit.prevent>
          <UiInput
            v-model="name"
            label="Name"
            hint="As on your passport"
            required
          />
          <UiInput v-model="email" label="Email" type="email" />
          <UiInput
            v-model="quantity"
            label="Quantity"
            type="number"
            error="Must be at least 1"
          />
          <UiInput label="Disabled" disabled model-value="Read only value" />
          <UiTextarea v-model="notes" label="Notes" hint="Optional" />
          <UiField
            v-slot="{ id, describedBy, invalid }"
            label="Plan (UiField around a custom control)"
            hint="Pick one"
          >
            <select
              :id="id"
              v-model="plan"
              :aria-describedby="describedBy"
              :aria-invalid="invalid"
            >
              <option value="free">Free</option>
              <option value="paid">Paid</option>
            </select>
          </UiField>
        </form>
      </section>

      <section aria-labelledby="modals-heading">
        <h2 id="modals-heading">UiModal</h2>
        <p>Last close reason: {{ lastCloseReason ?? "none yet" }}</p>
        <ul class="playground__row">
          <li v-for="size in MODAL_SIZES" :key="size">
            <UiButton @click="openModalSize = size">Open {{ size }}</UiButton>
          </li>
          <li>
            <UiButton @click="isLockedOpen = true"
              >Open not dismissible</UiButton
            >
          </li>
          <li>
            <UiButton @click="isOuterOpen = true">Open stacked</UiButton>
          </li>
        </ul>

        <UiModal
          v-for="size in MODAL_SIZES"
          :key="size"
          :open="openModalSize === size"
          :title="`Modal, size ${size}`"
          :size="size"
          closable
          @update:open="closeSizedModal"
          @close="recordClose"
        >
          <p>Closes with Escape, the backdrop, or the close button.</p>
          <template #footer>
            <UiButton variant="accent" @click="closeSizedModal">Done</UiButton>
          </template>
        </UiModal>

        <UiModal
          v-model:open="isLockedOpen"
          title="Not dismissible"
          :dismissible="false"
          @close="recordClose"
        >
          <p>Escape and the backdrop do nothing. Only the button closes it.</p>
          <template #footer>
            <UiButton variant="accent" @click="isLockedOpen = false">
              Close
            </UiButton>
          </template>
        </UiModal>

        <UiModal
          v-model:open="isOuterOpen"
          title="Outer modal"
          @close="recordClose"
        >
          <UiInput label="Inside the outer modal" />
          <template #footer>
            <UiButton @click="isInnerOpen = true">Open inner modal</UiButton>
          </template>
        </UiModal>

        <UiModal
          v-model:open="isInnerOpen"
          title="Inner modal"
          size="sm"
          @close="recordClose"
        >
          <p>Escape closes this one first, then the outer one.</p>
        </UiModal>
      </section>

      <section aria-labelledby="consent-heading">
        <h2 id="consent-heading">UiConsentBanner, UiCookieSettingsLink</h2>
        <p v-if="services.length === 0">
          Both render only when a consent service is configured. Set
          <code>NUXT_PUBLIC_GA_MEASUREMENT_ID</code> or
          <code>SENTRY_DSN</code> before starting the playground to see them.
        </p>
        <p><UiCookieSettingsLink /></p>
      </section>
    </main>

    <UiConsentBanner privacy-href="#consent-heading" />
  </div>
</template>

<style scoped>
.playground {
  display: flex;
  flex-direction: column;
  gap: 2rem;
  max-width: 64rem;
  margin: 0 auto;
  padding: 2rem 1.5rem;
}

.playground__header {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding-bottom: 1.5rem;
  border-bottom: 1px solid var(--ui-border);
}

.playground__controls {
  display: flex;
  flex-wrap: wrap;
  gap: 1.5rem;
}

.playground__controls fieldset {
  margin: 0;
  padding: 0.75rem 1rem;
  border: 1px solid var(--ui-border);
  border-radius: var(--ui-radius);
}

.playground__main {
  display: flex;
  flex-direction: column;
  gap: 2.5rem;
}

.playground__main section {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.playground__row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.75rem;
  margin: 0;
  padding: 0;
  list-style: none;
}

.playground__stack {
  display: flex;
  flex-direction: column;
  gap: 1rem;
  max-width: 28rem;
}
</style>

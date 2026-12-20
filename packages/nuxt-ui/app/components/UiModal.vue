<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
} from "vue";
import { findInitialFocus, wrapTabFocus } from "../../shared/lib/focus.ts";
import {
  getModalStack,
  type ModalHandle,
} from "../../shared/lib/modal-stack.ts";
import type { ModalCloseReason, ModalSize } from "../../shared/lib/ui-types.ts";

const DEFAULT_CLOSE_LABEL = "Close";
const DEFAULT_SIZE: ModalSize = "md";
const MODAL_SIZES: readonly ModalSize[] = ["sm", "md", "lg"];

const props = withDefaults(
  defineProps<{
    title: string;
    dismissible?: boolean;
    closable?: boolean;
    closeLabel?: string;
    size?: ModalSize;
  }>(),
  {
    dismissible: true,
    closable: false,
    closeLabel: DEFAULT_CLOSE_LABEL,
    size: DEFAULT_SIZE,
  },
);
const open = defineModel<boolean>("open", { default: false });
const emit = defineEmits<{ close: [reason: ModalCloseReason] }>();

const titleId = useId();
const showCloseButton = computed(() => props.closable && props.dismissible);
const closeButtonLabel = computed(
  () => props.closeLabel.trim() || DEFAULT_CLOSE_LABEL,
);
// An unknown size (a loose string from an untyped caller) keeps the default width.
const sizeClass = computed(
  () =>
    `ui-modal--${MODAL_SIZES.includes(props.size) ? props.size : DEFAULT_SIZE}`,
);
const dialogRef = ref<HTMLDialogElement | null>(null);
let handle: ModalHandle | null = null;
let pendingReason: ModalCloseReason | null = null;
let pressStartedOnBackdrop = false;

function show(): void {
  const dialog = dialogRef.value;
  if (!dialog?.isConnected || handle) {
    return;
  }
  pendingReason = null;
  handle = getModalStack().enter(dialog);
  dialog.showModal();
  (findInitialFocus(dialog) ?? dialog).focus();
}

function hide(): void {
  if (!handle) {
    return;
  }
  if (dialogRef.value?.open) {
    dialogRef.value.close();
  }
  handle.release();
  handle = null;
  emit("close", pendingReason ?? "programmatic");
  pendingReason = null;
}

async function requestClose(reason: ModalCloseReason): Promise<void> {
  if (!open.value) {
    return;
  }
  pendingReason = reason;
  open.value = false;
  await nextTick();
  // A parent that refused the close must not leave its reason for a later one.
  if (open.value) {
    pendingReason = null;
  }
}

function dismiss(reason: ModalCloseReason): void {
  if (props.dismissible) {
    void requestClose(reason);
  }
}

function onCloseButton(): void {
  dismiss("close-button");
}

function onCancel(event: Event): void {
  // The browser would close the dialog itself; the open state decides instead.
  event.preventDefault();
  dismiss("escape");
}

function onPointerdown(event: PointerEvent): void {
  pressStartedOnBackdrop = event.target === dialogRef.value;
}

// The dialog fills the backdrop's click target only outside the panel, so a
// click whose target is the dialog itself landed on the backdrop.
function onClick(event: MouseEvent): void {
  const startedOnBackdrop = pressStartedOnBackdrop;
  pressStartedOnBackdrop = false;
  if (event.target !== dialogRef.value || !startedOnBackdrop) {
    return;
  }
  dismiss("backdrop");
}

// Chrome closes a dialog whose cancel event was prevented when Escape is
// pressed twice in a row, so Escape is handled here, before the browser's own
// close request exists.
function onEscape(event: KeyboardEvent): void {
  event.preventDefault();
  dismiss("escape");
}

// A modal nested in this one's slot handles its own keys first; a control that
// already used the key (a popup closing on Escape) leaves the modal open.
function isKeyForThisModal(event: KeyboardEvent, dialog: HTMLElement): boolean {
  const target = event.target as Element;
  return (
    target.closest("dialog") === dialog &&
    !event.defaultPrevented &&
    !event.isComposing
  );
}

function onKeydown(event: KeyboardEvent): void {
  const dialog = dialogRef.value;
  if (!dialog || !isKeyForThisModal(event, dialog)) {
    return;
  }
  if (event.key === "Escape") {
    onEscape(event);
    return;
  }
  if (event.key !== "Tab") {
    return;
  }
  const target = wrapTabFocus(dialog, document.activeElement, event.shiftKey);
  if (!target) {
    return;
  }
  event.preventDefault();
  target.focus();
}

function reshow(): void {
  const dialog = dialogRef.value;
  if (!dialog?.isConnected) {
    return;
  }
  dialog.showModal();
  (findInitialFocus(dialog) ?? dialog).focus();
}

// A dialog closed by the browser (for example a `method="dialog"` form, or a
// second Escape with focus outside the panel). A non-dismissible modal is shown
// again without telling the parent; otherwise, when the parent keeps `open`
// true, the dialog is shown again so the two agree.
async function onNativeClose(): Promise<void> {
  // The event of our own close() arrives later, possibly after a reopen.
  if (!handle || dialogRef.value?.open) {
    return;
  }
  if (!props.dismissible) {
    reshow();
    return;
  }
  pendingReason ??= "programmatic";
  open.value = false;
  await nextTick();
  if (!open.value) {
    return;
  }
  pendingReason = null;
  reshow();
}

function refocusDialog(): void {
  const dialog = dialogRef.value;
  if (!dialog) {
    return;
  }
  (findInitialFocus(dialog) ?? dialog).focus();
}

// Removing the focused close button would drop focus out of the dialog.
watch(
  showCloseButton,
  async (isShown) => {
    const closeButton = dialogRef.value?.querySelector(".ui-modal__close");
    if (isShown || !closeButton || closeButton !== document.activeElement) {
      return;
    }
    await nextTick();
    refocusDialog();
  },
  { flush: "pre" },
);

watch(open, (isOpen) => (isOpen ? show() : hide()), { flush: "post" });

onMounted(() => {
  if (open.value) {
    show();
  }
});

// Unmounting while open must still unlock scrolling and return focus.
onBeforeUnmount(() => {
  if (dialogRef.value?.open) {
    dialogRef.value.close();
  }
  handle?.release();
  handle = null;
});
</script>

<template>
  <dialog
    ref="dialogRef"
    class="ui-modal"
    :class="sizeClass"
    tabindex="-1"
    :aria-labelledby="titleId"
    @cancel="onCancel"
    @close="onNativeClose"
    @pointerdown="onPointerdown"
    @click="onClick"
    @keydown="onKeydown"
  >
    <div class="ui-modal__panel">
      <div v-if="showCloseButton" class="ui-modal__header">
        <h2 :id="titleId" class="ui-modal__title">
          <slot name="title">{{ title }}</slot>
        </h2>
        <button
          type="button"
          class="ui-modal__close"
          :aria-label="closeButtonLabel"
          @click="onCloseButton"
        >
          <svg
            viewBox="0 0 16 16"
            width="16"
            height="16"
            aria-hidden="true"
            focusable="false"
          >
            <path
              d="M3 3l10 10M13 3L3 13"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </button>
      </div>
      <h2 v-else :id="titleId" class="ui-modal__title">
        <slot name="title">{{ title }}</slot>
      </h2>
      <div class="ui-modal__body">
        <slot />
      </div>
      <footer v-if="$slots.footer" class="ui-modal__footer">
        <slot name="footer" />
      </footer>
    </div>
  </dialog>
</template>

<style scoped>
.ui-modal {
  box-sizing: border-box;
  width: min(var(--ui-modal-width, 32rem), calc(100vw - 2rem));
  margin: auto;
  padding: 0;
  overflow: hidden;
  color: var(--ui-ink);
  background: var(--ui-surface);
  border: 1px solid var(--ui-border);
  border-radius: var(--ui-radius);
}

.ui-modal--sm {
  --ui-modal-width: 24rem;
}

.ui-modal--md {
  --ui-modal-width: 32rem;
}

.ui-modal--lg {
  --ui-modal-width: 48rem;
}

.ui-modal::backdrop {
  background: var(--ui-backdrop);
}

.ui-modal:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: -2px;
}

/* The panel scrolls, not the dialog, so a click on a scrollbar is never a backdrop click. */
.ui-modal__panel {
  box-sizing: border-box;
  max-height: calc(100dvh - 2rem);
  overflow: auto;
  display: flex;
  flex-direction: column;
  gap: 1rem;
  padding: 1.25rem;
}

.ui-modal__title {
  margin: 0;
  font-size: 1.125rem;
  font-weight: 600;
}

.ui-modal__header {
  display: flex;
  gap: 0.75rem;
  align-items: flex-start;
  justify-content: space-between;
}

.ui-modal__close {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  padding: 0.25rem;
  color: var(--ui-ink);
  cursor: pointer;
  background: transparent;
  border: 1px solid transparent;
  border-radius: var(--ui-radius);
}

.ui-modal__close:focus-visible {
  outline: 2px solid var(--ui-accent);
  outline-offset: 2px;
}

.ui-modal__footer {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
  justify-content: flex-end;
}
</style>

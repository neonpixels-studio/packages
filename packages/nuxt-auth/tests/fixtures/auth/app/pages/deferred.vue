<script setup lang="ts">
const { isLoaded, isSignedIn, userId } = useClerkAuth();
const { user } = useClerkUser();
const authResolved = useAuthResolved();
// Whether the server's Clerk middleware ran for this request, kept in the
// payload so hydration sees the same value.
const serverAuthType = useState("server-auth-type", () =>
  import.meta.server ? typeof useRequestEvent()?.context.auth : "",
);
const deferral = useNuxtApp().$clerkDeferral;
</script>

<template>
  <main
    id="auth-state"
    :data-server-auth="serverAuthType"
    :data-clerk="deferral ? 'deferred' : 'installed'"
    :data-loaded="isLoaded"
    :data-signed-in="isSignedIn"
    :data-user-id="userId"
    :data-user="user === null ? 'none' : 'some'"
    :data-resolved="authResolved"
  >
    deferred
  </main>
</template>

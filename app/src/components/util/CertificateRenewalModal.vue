<template>
    <TablerModal>
        <div
            class='modal-status'
            :class='appStore.certificate.expired ? "bg-red" : "bg-yellow"'
        />
        <div
            ref='container'
            class='modal-body py-4 certificate-renewal'
            @focusout='keepFocus'
        >
            <LoginBox renew />
        </div>
    </TablerModal>
</template>

<script setup lang='ts'>
import { onMounted, ref, watch } from 'vue';
import { TablerModal } from '@tak-ps/vue-tabler';
import LoginBox from './LoginBox.vue';
import { loginConfig } from '../../utils/login-config.ts';
import { useAppStore } from '../../stores/app.ts';

const appStore = useAppStore();

const container = ref<HTMLElement | null>(null);

// TablerModal focuses itself on the tick after it mounts
function focusPassword(): void {
    setTimeout(() => container.value?.querySelector('input')?.focus());
}

// A modal opening underneath focuses itself while the user may be typing
function keepFocus(event: FocusEvent): void {
    const target = event.relatedTarget;
    if (!(target instanceof Element) || !target.closest('.modal')) return;
    if (target.closest('.modal') !== container.value?.closest('.modal')) focusPassword();
}

onMounted(focusPassword);
watch(() => loginConfig.loaded, focusPassword);
</script>

<style>
/* The map may be unable to load until the certificate is renewed - stay above its loading modal */
.modal:has(.certificate-renewal) {
    z-index: 1060;
}
</style>

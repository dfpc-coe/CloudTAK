<template>
    <img
        ref='img'
        :src='objectUrl'
        :alt='alt'
    >
</template>

<script setup lang='ts'>
import { ref, watch, onMounted, onBeforeUnmount, useTemplateRef } from 'vue';
import { fetchImage } from './proxyImages.ts';

/** AuthImage - an image of the CloudTAK API, requested with the session token in a header and never in its address */
const props = withDefaults(defineProps<{
    src?: string | URL;
    alt?: string;
    lazy?: boolean;
}>(), {
    src: undefined,
    alt: undefined,
    lazy: false
});

const emit = defineEmits<{
    (e: 'error', err: Error): void
}>();

const img = useTemplateRef<HTMLImageElement>('img');
const objectUrl = ref<string | undefined>();
const visible = ref(false);

let observer: IntersectionObserver | undefined;
let request = 0;

function release(): void {
    if (objectUrl.value) URL.revokeObjectURL(objectUrl.value);
    objectUrl.value = undefined;
}

async function load(): Promise<void> {
    const current = ++request;
    release();

    if (!props.src || !visible.value) return;

    try {
        const blob = await fetchImage(props.src);
        if (current !== request) return;
        objectUrl.value = URL.createObjectURL(blob);
    } catch (err) {
        if (current === request) emit('error', err instanceof Error ? err : new Error(String(err)));
    }
}

watch(() => String(props.src ?? ''), load);
watch(visible, load);

onMounted(() => {
    if (!props.lazy || typeof IntersectionObserver === 'undefined' || !img.value) {
        visible.value = true;
        return;
    }

    observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        observer?.disconnect();
        visible.value = true;
    }, { rootMargin: '200px' });

    observer.observe(img.value);
});

onBeforeUnmount(() => {
    request++;
    observer?.disconnect();
    release();
});
</script>

import { expect, type Page } from '@playwright/test';
import { cloudtakUrl } from './env.ts';
import { authHeaders } from './missions.ts';

export type ProfileFeature = {
    id: string;
    properties: {
        callsign: string;
        type: string;
        remarks?: string;
        archived?: boolean;
        attachments?: string[];
        bearing?: number;
        range?: number;
        center?: number[];
        stroke?: string;
        'stroke-style'?: string;
        'stroke-width'?: number;
        'stroke-opacity'?: number;
        'marker-color'?: string;
        'marker-opacity'?: number;
        shape?: {
            ellipse?: {
                major: number;
                minor: number;
                angle: number;
            };
        };
    };
    geometry: {
        type: string;
        coordinates: number[];
    };
};

export type CoreEvent = {
    id: string;
    name: string;
    type: string;
    priority: string;
    location: string | null;
    remarks: string | null;
    active: boolean;
    geometry: {
        type: string;
        coordinates: number[];
    };
};

export async function apiListProfileFeatures(page: Page): Promise<ProfileFeature[]> {
    const res = await page.request.get(`${cloudtakUrl()}/api/profile/feature?limit=200`, {
        headers: await authHeaders(page),
    });
    expect(res.ok(), `profile feature list should succeed, got HTTP ${res.status()}`).toBe(true);
    const body = await res.json() as { items: ProfileFeature[] };
    return body.items;
}

export async function apiDeleteProfileFeature(page: Page, id: string): Promise<void> {
    const res = await page.request.delete(
        `${cloudtakUrl()}/api/profile/feature/${encodeURIComponent(id)}`,
        { headers: await authHeaders(page) },
    );
    expect(res.ok(), `profile feature delete should succeed, got HTTP ${res.status()}`).toBe(true);
}

// Created points sync to the server through the feature outbox, so allow for lag
export async function waitForProfileFeature(page: Page, callsign: string): Promise<ProfileFeature> {
    let found: ProfileFeature | undefined;
    await expect.poll(async () => {
        const items = await apiListProfileFeatures(page);
        found = items.find((feat) => feat.properties.callsign === callsign);
        return found !== undefined;
    }, { timeout: 30_000, message: `feature "${callsign}" should sync to the server` }).toBe(true);
    return found as ProfileFeature;
}

// Remove every synced feature whose callsign starts with the prefix
export async function cleanupProfileFeatures(page: Page, prefix: string): Promise<number> {
    const items = await apiListProfileFeatures(page);
    const mine = items.filter((feat) => feat.properties.callsign.startsWith(prefix));
    for (const feat of mine) {
        await apiDeleteProfileFeature(page, feat.id);
    }
    return mine.length;
}

export async function apiListCoreEvents(page: Page): Promise<CoreEvent[]> {
    const res = await page.request.get(`${cloudtakUrl()}/api/core/event`, {
        headers: await authHeaders(page),
    });
    expect(res.ok(), `core event list should succeed, got HTTP ${res.status()}`).toBe(true);
    const body = await res.json() as { items: CoreEvent[] };
    return body.items;
}

export async function apiGetCoreEvent(page: Page, id: string): Promise<CoreEvent> {
    const res = await page.request.get(
        `${cloudtakUrl()}/api/core/event/${encodeURIComponent(id)}`,
        { headers: await authHeaders(page) },
    );
    expect(res.ok(), `core event fetch should succeed, got HTTP ${res.status()}`).toBe(true);
    return await res.json() as CoreEvent;
}

export async function apiDeleteCoreEvent(page: Page, id: string): Promise<void> {
    const res = await page.request.delete(
        `${cloudtakUrl()}/api/core/event/${encodeURIComponent(id)}`,
        { headers: await authHeaders(page) },
    );
    expect(res.ok(), `core event delete should succeed, got HTTP ${res.status()}`).toBe(true);
}

// Remove every event whose name starts with the prefix
export async function cleanupCoreEvents(page: Page, prefix: string): Promise<number> {
    const items = await apiListCoreEvents(page);
    const mine = items.filter((event) => event.name.startsWith(prefix));
    for (const event of mine) {
        await apiDeleteCoreEvent(page, event.id);
    }
    return mine.length;
}

// Drawn features are saved as "New Feature", so cleanup works from an id snapshot
export async function snapshotFeatureIds(page: Page): Promise<Set<string>> {
    return new Set((await apiListProfileFeatures(page)).map((feat) => feat.id));
}

// Remove every "New Feature" that was not in the snapshot. With derived, also remove what Split and
// Buffer make from one ("New Feature (1)", "New Feature (Buffer)") and anything starting with prefix.
export async function cleanupNewFeatures(
    page: Page,
    before: Set<string>,
    derived?: { prefix: string },
): Promise<number> {
    const items = await apiListProfileFeatures(page);
    const mine = items.filter((feat) => {
        if (before.has(feat.id)) return false;
        const name = feat.properties.callsign;
        if (name === 'New Feature') return true;
        return derived !== undefined && (name.startsWith('New Feature (') || name.startsWith(derived.prefix));
    });
    for (const feat of mine) {
        await apiDeleteProfileFeature(page, feat.id);
    }
    return mine.length;
}

// Features created in the app reach the server through the outbox; wait out that lag
// once, then return what is new since the snapshot (for "nothing was saved" checks)
export async function newFeaturesAfterSettle(page: Page, before: Set<string>): Promise<ProfileFeature[]> {
    await page.waitForTimeout(4_000);
    return (await apiListProfileFeatures(page)).filter((feat) => !before.has(feat.id));
}

// Wait for the features a draw created (ids not in the snapshot) to reach the server
export async function waitForNewFeatures(page: Page, before: Set<string>, count = 1): Promise<ProfileFeature[]> {
    let found: ProfileFeature[] = [];
    await expect.poll(async () => {
        found = (await apiListProfileFeatures(page)).filter((feat) => !before.has(feat.id));
        return found.length;
    }, { timeout: 45_000, message: `${count} new feature(s) should sync to the server` }).toBe(count);
    return found;
}

// Wait for one saved feature by id and return it (the id is known once a draw redirects to /cot/<id>)
export async function waitForProfileFeatureById(page: Page, id: string): Promise<ProfileFeature> {
    let found: ProfileFeature | undefined;
    await expect.poll(async () => {
        found = (await apiListProfileFeatures(page)).find((feat) => feat.id === id);
        return found !== undefined;
    }, { timeout: 30_000, message: `feature ${id} should sync to the server` }).toBe(true);
    return found as ProfileFeature;
}

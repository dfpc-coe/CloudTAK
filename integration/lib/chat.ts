import { expect, type APIRequestContext, type Page } from '@playwright/test';
import { cloudtakUrl } from './env.ts';
import { authHeaders } from './missions.ts';

export type Chatroom = {
    id: string;
    type: string;
    name: string;
    members: { uid: string; callsign: string }[];
};

type Headers = Record<string, string>;

// TAK client uid and callsign of a user who is connected, read from the clients list
export async function apiGetClient(page: Page, username: string): Promise<{ uid: string; callsign: string }> {
    const res = await page.request.get(`${cloudtakUrl()}/api/marti/clients?secago=3600`, { headers: await authHeaders(page) });
    expect(res.ok(), `clients list should succeed, got HTTP ${res.status()}`).toBe(true);
    const body = await res.json() as { data?: Array<{ uid: string; callsign: string; username: string }>; items?: Array<{ uid: string; callsign: string; username: string }> };
    const client = (body.data ?? body.items ?? []).find((c) => c.username?.toLowerCase() === username.toLowerCase());
    if (!client) throw new Error(`No connected TAK client found for ${username}`);
    return { uid: client.uid, callsign: client.callsign };
}

export async function apiProfileCallsign(request: APIRequestContext, headers: Headers): Promise<string> {
    const res = await request.get(`${cloudtakUrl()}/api/profile`, { headers });
    expect(res.ok(), `profile should load, got HTTP ${res.status()}`).toBe(true);
    return ((await res.json()) as { tak_callsign: string }).tak_callsign;
}

// Send an ephemeral point (nothing saved on the server) from the user behind `headers` to one named user.
// It is addressed with dest and never broadcast; an empty dest would reach everyone, so it throws instead.
export async function apiSendPointToUser(
    request: APIRequestContext,
    headers: Headers,
    point: { id: string; name: string; lng: number; lat: number; creator: { uid: string; callsign: string }; destUid: string },
): Promise<void> {
    if (!point.destUid) throw new Error('refusing to send a point without a destination user');

    const now = new Date();
    const type = 'a-f-G-E-V-C';
    const res = await request.put(`${cloudtakUrl()}/api/profile/feature?submit=true&archive=false&broadcast=false`, {
        headers,
        data: {
            id: point.id,
            type: 'Feature',
            path: '/',
            properties: {
                id: point.id,
                type,
                how: 'h-g-i-g-o',
                callsign: point.name,
                time: now.toISOString(),
                start: now.toISOString(),
                stale: new Date(now.getTime() + 10 * 60_000).toISOString(),
                center: [point.lng, point.lat],
                creator: { uid: point.creator.uid, callsign: point.creator.callsign, time: now.toISOString(), type },
                dest: [{ uid: point.destUid }],
            },
            geometry: { type: 'Point', coordinates: [point.lng, point.lat] },
        },
    });
    expect(res.ok(), `sending the point should succeed, got HTTP ${res.status()}`).toBe(true);
}

export async function apiListChatrooms(request: APIRequestContext, headers: Headers): Promise<Chatroom[]> {
    const res = await request.get(`${cloudtakUrl()}/api/chatroom`, { headers });
    expect(res.ok(), `chatroom list should succeed, got HTTP ${res.status()}`).toBe(true);
    return ((await res.json()) as { items: Chatroom[] }).items;
}

// Leave every direct room with the given member; a left room only drops out of that user's list
// (the room record itself stays on the server)
export async function leaveDirectRooms(request: APIRequestContext, headers: Headers, memberUid: string): Promise<number> {
    const rooms = (await apiListChatrooms(request, headers))
        .filter((room) => room.type === 'direct' && room.members.some((member) => member.uid === memberUid));
    for (const room of rooms) {
        const res = await request.delete(`${cloudtakUrl()}/api/chatroom/${room.id}`, { headers });
        expect(res.ok(), `leaving the room should succeed, got HTTP ${res.status()}`).toBe(true);
    }
    return rooms.length;
}

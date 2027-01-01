import { shallowRef, watchEffect } from 'vue';
import type { Component, ShallowRef } from 'vue';
import type { MapGeoJSONFeature } from 'maplibre-gl';
import type COT from '../../base/cot.ts';
import type { Feature } from '../../types.ts';
import Registry from './registry.ts';

/** What an action is carried out on */
export type FeatureSubject =
    /** A CoT on the map */
    | { kind: 'cot'; cot: COT; /** Whether the user may change the CoT */ editable: boolean }
    /** A feature of an overlay or basemap */
    | { kind: 'feature'; feature: Feature | MapGeoJSONFeature }
    /** A place on the map nothing is drawn at, with the feature that would be created there */
    | { kind: 'point'; coordinates: number[]; name?: string; feature?: Feature }
    /** An Event or Device */
    | { kind: 'entity'; id: string; name?: string; coordinates: number[] };

export type FeatureSubjectKind = FeatureSubject['kind'];

/** The radial menu on the map, or the button row or More menu of the view describing the subject */
export type FeatureActionSurface = 'radial' | 'toolbar' | 'menu';

export type FeatureActionContext<K extends FeatureSubjectKind = FeatureSubjectKind> = {
    surface: FeatureActionSurface;
    subject: Extract<FeatureSubject, { kind: K }>;
    /** Where the radial menu was opened */
    lngLat?: { lng: number; lat: number };
};

export type FeatureActionRadial = {
    /** Drawn as a destructive action */
    danger?: boolean;
    /** Key of the action this one is nested under */
    parent?: string;
};

export type FeatureActionToolbar<K extends FeatureSubjectKind = FeatureSubjectKind> = {
    active?: (ctx: FeatureActionContext<K>) => boolean;
    /** Replaces `icon` while `active` */
    activeIcon?: Component;
    /** CSS colour of the icon while `active` */
    activeColor?: string;
};

export type FeatureActionConfig<K extends FeatureSubjectKind = FeatureSubjectKind> = {
    /** Unique key, adding an action with a key already in use replaces it */
    key: string;
    /** Position within each surface, lowest first */
    order?: number;
    /** The kinds of subject the action applies to, which `ctx.subject` is then one of */
    subjects: K[];
    /** Offer the action in the radial menu */
    radial?: boolean | FeatureActionRadial;
    /** Offer the action in the button row */
    toolbar?: boolean | FeatureActionToolbar<K>;
    /** Offer the action in the More menu */
    menu?: boolean;
    label: string | ((ctx: FeatureActionContext<K>) => string);
    /** Rendered with `size` and `stroke` props, as Tabler icons accept */
    icon: Component;
    /** The action is offered unless this resolves false */
    visible?: (ctx: FeatureActionContext<K>) => boolean | Promise<boolean>;
    /** Omitted by an action that only holds nested actions */
    onClick?: (ctx: FeatureActionContext<K>) => unknown;
};

/** An action as displayed, resolved against a context */
export type FeatureAction = {
    key: string;
    label: string;
    icon: Component;
    color?: string;
    danger?: boolean;
    parent?: string;
    onClick?: () => unknown;
};

export const featureActions = new Registry<FeatureActionConfig>();

/**
 * The actions offered in a context. Every option is read before the first
 * await so a calling effect tracks what the actions depend on
 */
export async function resolveFeatureActions(ctx: FeatureActionContext): Promise<FeatureAction[]> {
    const candidates = featureActions.items.value
        .filter((config) => config[ctx.surface] && config.subjects.includes(ctx.subject.kind))
        .map((config) => {
            const radial = ctx.surface === 'radial' && typeof config.radial === 'object' ? config.radial : {};
            const toolbar = ctx.surface === 'toolbar' && typeof config.toolbar === 'object' ? config.toolbar : {};
            const active = toolbar.active ? toolbar.active(ctx) : false;
            const onClick = config.onClick;

            return {
                visible: config.visible ? config.visible(ctx) : true,
                action: {
                    key: config.key,
                    label: typeof config.label === 'string' ? config.label : config.label(ctx),
                    icon: (active && toolbar.activeIcon) || config.icon,
                    color: active ? toolbar.activeColor : undefined,
                    danger: radial.danger,
                    parent: radial.parent,
                    onClick: onClick ? () => onClick(ctx) : undefined,
                } as FeatureAction
            };
        });

    const visible = await Promise.all(candidates.map((candidate) => candidate.visible));
    return candidates.filter((_, i) => visible[i]).map((candidate) => candidate.action);
}

/**
 * Follow the actions offered on a surface as the subject and registry change
 * @param subject Returns the subject, or nothing while there is none
 */
export function useFeatureActions(
    surface: FeatureActionSurface,
    subject: () => FeatureSubject | undefined
): ShallowRef<FeatureAction[]> {
    const actions = shallowRef<FeatureAction[]>([]);
    let run = 0;

    watchEffect(async () => {
        const id = ++run;
        const value = subject();
        const resolved = value ? await resolveFeatureActions({ surface, subject: value }) : [];
        if (id === run) actions.value = resolved;
    });

    return actions;
}

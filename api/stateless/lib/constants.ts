/**
 * Shared API constants: default query parameters, field schemas and limits
 */

import { Type } from '@sinclair/typebox';
import { GenericListOrder } from '@openaddresses/batch-generic';

export const Limit = Type.Integer({
    default: 10,
    minimum: 1,
    maximum: 100,
    description: 'Limit the number of responses returned',
});

export const LimitAll = Type.Integer({
    default: 10,
    minimum: 0,
    maximum: 1000,
    description: 'Limit the number of responses returned. Use 0 to return all results without pagination; otherwise the limit is capped at 1000.',
});

export const Page = Type.Integer({
    default: 0,
    minimum: 0,
    description: 'Iterate through "pages" of items based on the "limit" query param',
});

export const Order = Type.Enum(GenericListOrder, {
    default: GenericListOrder.ASC,
    description: 'Order in which results are returned based on the "sort" query param',
});

export const Filter = Type.String({
    default: '',
    minLength: 0,
    maxLength: 64,
    description: 'Filter results by a human readable name field',
});

export const NameField = Type.String({
    minLength: 1,
    maxLength: 64,
    description: 'Human readable name',
});

export const DescriptionField = Type.String({
    minLength: 0,
    maxLength: 1024,
    description: 'Human readable description',
});

/** Largest response body accepted from an external service */
export const ExternalResponseBytes = 10 * 1024 * 1024;

/** Largest response body accepted from an external feature query */
export const ExternalFeatureBytes = 25 * 1024 * 1024;

/** Largest README accepted from an Integration's readme URL */
export const ExternalReadmeBytes = 1024 * 1024;

/** Largest image accepted for a single Icon pulled from an external service */
export const ExternalIconBytes = 1024 * 1024;

export const ProxyRequestBytes = 256 * 1024;
export const ProxyResponseBytes = 1024 * 1024;
export const ProxyImageBytes = 10 * 1024 * 1024;
export const ProxyImageCacheSeconds = 3600;
export const ProxyTimeoutMs = 15_000;

/** Features accepted by a single Mission CoT submission */
export const MissionCotSubmitMax = 100;

/** Rows returned when a Board or Form lists everything it owns */
export const BoardListMax = 1000;

/** Layers that can diff sync into a single Data Sync */
export const DataSyncLayersMax = 5;

export const LogLinesDefault = 150;
export const LogLinesMax = 1000;

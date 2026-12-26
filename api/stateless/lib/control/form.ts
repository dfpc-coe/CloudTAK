import type { Static } from '@sinclair/typebox';
import Err from '@openaddresses/batch-error';
import { Ajv } from 'ajv';
import type { ValidateFunction } from 'ajv';
import { RE2JS } from 're2js';
import { sql } from 'drizzle-orm';
import type { GenericList, GenericListInput } from '@openaddresses/batch-generic';
import type { AuthUser } from '../../../common/auth.js';
import type { CoreFormResponse, CoreFormResponseResponse } from '../../../common/types.js';
import type ConfigStateless from '../../config.js';
import { userChannels, userWriteChannels, ensureWriteChannels } from '../../../common/control/tak-channels.js';
import EntityControl from './entity.js';
import { isOwner, isOwnerOrAdmin } from '../../../common/access.js';

const regExp = Object.assign((pattern: string) => {
    const re = RE2JS.compile(pattern);
    return {
        test: (str: string) => re.matcher(str).find(),
        // Ajv keys its compiled pattern cache on toString()
        toString: () => pattern,
    };
}, { code: 'regExp' });

/**
 * Compile a Form schema with `pattern` keywords evaluated in linear time,
 * refusing async schemas whose validators return a Promise instead of a result
 */
function compile(schema: Record<string, unknown>): { ajv: Ajv; validate: ValidateFunction } {
    const ajv = new Ajv({ allErrors: true, code: { regExp } });

    const validate = ajv.compile(schema);

    if ('$async' in validate && validate.$async) {
        throw new Error('$async schemas are not supported');
    }

    return { ajv, validate };
}

/**
 * Access control and JSON Schema validation shared by the Core Form &
 * Form Response endpoints
 */
export default class FormControl {
    config: ConfigStateless;
    eventControl: EntityControl<'Event'>;

    constructor(config: ConfigStateless) {
        this.config = config;
        this.eventControl = new EntityControl(config, 'Event');
    }

    /** Is the requester the author of the Form - the user that created it or a System Admin */
    isFormAuthor(user: AuthUser, form: Static<typeof CoreFormResponse>): boolean {
        return isOwnerOrAdmin(user, form);
    }

    /** List the Forms visible to the requester - all for System Admins, otherwise their own and those shared with their active channels */
    async list(user: AuthUser, query: Omit<GenericListInput, 'where'> & {
        filter: string;
        channels?: number[];
    }): Promise<GenericList<Static<typeof CoreFormResponse>>> {
        if (user.is_admin()) {
            return await this.config.models.CoreForm.filtered(query);
        }

        return await this.config.models.CoreForm.filtered({
            ...query,
            visible: {
                username: user.email,
                channels: [...await userChannels(this.config, user.email)],
            },
        });
    }

    /** Channels a Form is newly shared with must be ones the user can send to */
    async ensureWrite(user: AuthUser, channels: number[], current: number[] = []): Promise<void> {
        const added = channels.filter(channel => !current.includes(channel));
        if (!added.length) return;

        ensureWriteChannels(await userWriteChannels(this.config, user.email), added, 'you are');
    }

    /**
     * A Form is visible to its author, System Admins, and any user with an
     * active channel the Form has been shared with
     */
    async ensureFormAccess(user: AuthUser, form: Static<typeof CoreFormResponse>): Promise<void> {
        if (this.isFormAuthor(user, form)) return;

        const shared = (form.channels || []).map(c => Number(c));
        if (shared.length) {
            const active = await userChannels(this.config, user.email);
            if (shared.some(c => active.has(c))) return;
        }

        throw new Err(403, null, 'You do not have permission to access this Form');
    }

    /** A Form the requester may see */
    async from(user: AuthUser, id: string): Promise<Static<typeof CoreFormResponse>> {
        const form = await this.config.models.CoreForm.augmented_from(id);

        await this.ensureFormAccess(user, form);

        return form;
    }

    /** A Form for its author alone - `action` names what only they may do */
    async fromAuthored(user: AuthUser, id: string, action: string): Promise<Static<typeof CoreFormResponse>> {
        const form = await this.config.models.CoreForm.augmented_from(id);

        if (!this.isFormAuthor(user, form)) {
            throw new Err(403, null, `Only the Form author can ${action} this Form`);
        }

        return form;
    }

    async fromUnchecked(id: string): Promise<Static<typeof CoreFormResponse>> {
        return await this.config.models.CoreForm.augmented_from(id);
    }

    async responseFromUnchecked(id: string): Promise<Static<typeof CoreFormResponseResponse>> {
        return await this.config.models.CoreFormResponse.augmented_from(id);
    }

    /**
     * Resolve a Response alongside the Form it was submitted against - the
     * caller must have access to the Form and the Response must belong to it
     */
    async responseAccess(user: AuthUser, form: string, id: string): Promise<{
        form: Static<typeof CoreFormResponse>;
        response: Static<typeof CoreFormResponseResponse>;
    }> {
        const f = await this.from(user, form);

        const response = await this.config.models.CoreFormResponse.augmented_from(id);

        if (response.form !== f.id) {
            throw new Err(404, null, 'Response does not belong to this Form');
        }

        return { form: f, response };
    }

    /** May the requester edit or delete a Response - the submitter, the Form author, or a System Admin */
    canEditResponse(user: AuthUser, form: Static<typeof CoreFormResponse>, response: Static<typeof CoreFormResponseResponse>): boolean {
        return this.isFormAuthor(user, form) || isOwner(user, response);
    }

    /**
     * Refuse Event links pointing at Events that don't exist or that the
     * caller cannot access - linking surfaces the Response to the Event's
     * viewers, so it requires the same access as reading the Event
     */
    async ensureEvents(user: AuthUser, events: string[]): Promise<void> {
        for (const event of events) {
            await this.eventControl.from(user, event, null);
        }
    }

    /**
     * The required Forms of a Column the given Event has no linked Response
     * for - placing an Event into a Column is refused until this is empty
     */
    async missingRequiredForms(column: string, event: string): Promise<Array<Static<typeof CoreFormResponse>>> {
        const required = await this.config.models.CoreFormColumn.list({
            limit: 1000,
            where: sql`"column" = ${column} AND required = True`,
        });

        if (!required.items.length) return [];

        const have = await this.config.models.CoreFormResponse.answered(required.items.map(r => r.form), event);
        const missing = required.items.filter(r => !have.has(r.form));

        if (!missing.length) return [];

        return await this.config.models.CoreForm.augmented_in(missing.map(m => m.form));
    }

    /** Refuse a Form schema that is not a compilable JSON Schema */
    ensureValidSchema(schema: Record<string, unknown>): void {
        try {
            compile(schema);
        } catch (err) {
            throw new Err(400, err instanceof Error ? err : new Error(String(err)), 'Invalid Schema');
        }
    }

    /** Validate submitted Response data against the Form's JSON Schema */
    validateResponse(form: Static<typeof CoreFormResponse>, response: Record<string, unknown>): void {
        let compiled;
        try {
            compiled = compile(form.schema);
        } catch (err) {
            throw new Err(400, err instanceof Error ? err : new Error(String(err)), 'Invalid Form Schema');
        }

        if (compiled.validate(response) !== true) {
            throw new Err(400, null, `Response does not match the Form schema: ${compiled.ajv.errorsText(compiled.validate.errors)}`);
        }
    }
}

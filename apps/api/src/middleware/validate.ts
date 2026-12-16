import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { ZodType, ZodTypeDef } from "zod";

export type ZodSchemaInput<TOutput = unknown> = ZodType<
    TOutput,
    ZodTypeDef,
    unknown
>;

export interface ValidateSchemas<
    TBody = unknown,
    TQuery = unknown,
    TParams = unknown,
> {
    body?: ZodSchemaInput<TBody>;
    query?: ZodSchemaInput<TQuery>;
    params?: ZodSchemaInput<TParams>;
}

export interface ValidatedPayload<
    TBody = unknown,
    TQuery = unknown,
    TParams = unknown,
> {
    body?: TBody;
    query?: TQuery;
    params?: TParams;
}

interface LocalsWithValidated {
    validated?: ValidatedPayload;
}

export function validate<
    TBody = unknown,
    TQuery = unknown,
    TParams = unknown,
>(schemas: ValidateSchemas<TBody, TQuery, TParams>): RequestHandler {
    return (req: Request, res: Response, next: NextFunction): void => {
        try {
            const locals = res.locals as LocalsWithValidated;
            const current: ValidatedPayload = { ...(locals.validated ?? {}) };

            if (schemas.body) {
                const parsedBody = schemas.body.parse(req.body);
                req.body = parsedBody;
                current.body = parsedBody;
            }

            if (schemas.query) {
                current.query = schemas.query.parse(req.query);
            }

            if (schemas.params) {
                current.params = schemas.params.parse(req.params);
            }

            locals.validated = current;
            next();
        } catch (err) {
            next(err);
        }
    };
}

export function getValidatedBody<TBody>(res: Response): TBody {
    const locals = res.locals as LocalsWithValidated;
    if (!locals.validated || locals.validated.body === undefined) {
        throw new Error("Validated body is missing on res.locals");
    }
    return locals.validated.body as TBody;
}

export function getValidatedQuery<TQuery>(res: Response): TQuery {
    const locals = res.locals as LocalsWithValidated;
    if (!locals.validated || locals.validated.query === undefined) {
        throw new Error("Validated query is missing on res.locals");
    }
    return locals.validated.query as TQuery;
}

export function getValidatedParams<TParams>(res: Response): TParams {
    const locals = res.locals as LocalsWithValidated;
    if (!locals.validated || locals.validated.params === undefined) {
        throw new Error("Validated params are missing on res.locals");
    }
    return locals.validated.params as TParams;
}

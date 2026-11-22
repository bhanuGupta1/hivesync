import type { ErrorRequestHandler, RequestHandler } from 'express';
import mongoose from 'mongoose';
import { HttpError, notFound } from '../lib/errors.js';
import type { Logger } from '../lib/logger.js';

export const notFoundRoute: RequestHandler = (_req, _res, next) => next(notFound('Route'));

export function errorHandler(logger: Logger): ErrorRequestHandler {
  return (err, req, res, _next) => {
    let error: HttpError;
    if (err instanceof HttpError) {
      error = err;
    } else if (err?.type === 'entity.too.large') {
      error = new HttpError(413, 'bad_request', 'Request body is too large');
    } else if (err?.type === 'entity.parse.failed') {
      error = new HttpError(400, 'bad_request', 'Request body is not valid JSON');
    } else if (err instanceof mongoose.Error.CastError) {
      error = notFound();
    } else {
      req.log?.error({ err }, 'unhandled error');
      if (!req.log) logger.error({ err }, 'unhandled error');
      error = new HttpError(500, 'internal', 'Something went wrong on our side');
    }
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details === undefined ? {} : { details: error.details }),
      },
    });
  };
}

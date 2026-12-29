export type ApiErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation_error'
  | 'internal_error';

export interface ApiError {
  code: ApiErrorCode;
  message: string;
}

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

export function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data };
}

export function fail<T = never>(code: ApiErrorCode, message: string): ApiResult<T> {
  return { ok: false, error: { code, message } };
}

interface PgLikeError {
  code?: string;
  status?: number;
  message?: string;
}

export function mapPostgrestError(err: PgLikeError | null | undefined): ApiError {
  if (!err) {
    return { code: 'internal_error', message: 'An unexpected error occurred.' };
  }

  if (err.status === 401) {
    return { code: 'unauthorized', message: 'Authentication is required.' };
  }

  switch (err.code) {
    case '42501':
      return { code: 'forbidden', message: 'You do not have permission to perform this action.' };
    case 'PGRST116':
    case 'P0001':
      return { code: 'not_found', message: 'The requested record was not found or is not accessible.' };
    case '23505':
      return { code: 'conflict', message: 'A conflicting record already exists.' };
    case '23503':
    case '23514':
    case '22023':
    case '22P02':
      return { code: 'validation_error', message: 'The provided data violates a constraint or reference.' };
    default:
      return { code: 'internal_error', message: 'Unable to complete the database operation.' };
  }
}

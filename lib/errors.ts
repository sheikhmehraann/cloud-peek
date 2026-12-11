export class AppError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status = 500, code = "internal_error") {
    super(message);
    this.name = "AppError";
    this.status = status;
    this.code = code;
  }
}

export class ProviderError extends AppError {
  constructor(message: string, status = 502, code = "provider_error") {
    super(message, status, code);
    this.name = "ProviderError";
  }
}

export class ValidationError extends AppError {
  constructor(message: string) {
    super(message, 400, "invalid_request");
    this.name = "ValidationError";
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

export function publicErrorMessage(error: unknown): string {
  if (error instanceof AppError) return error.message;
  return "Something went wrong while contacting the provider.";
}

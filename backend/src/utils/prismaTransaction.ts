function isRetryableSqliteConflict(error: unknown): boolean {
  if (!error || typeof error !== 'object') {
    return false;
  }
  const code = (error as { code?: unknown }).code;
  const message = (error as { message?: unknown }).message;
  return (
    code === 'P2034' ||
    (typeof message === 'string' &&
      (message.includes('SQLITE_BUSY') ||
        message.includes('database is locked') ||
        message.includes('Transaction failed due to a write conflict')))
  );
}

/**
 * Retries transient SQLite write-lock conflicts during parallel transactions.
 */
export async function runWithSqliteRetry<T>(
  operation: () => Promise<T>,
  maxAttempts = 6,
): Promise<T> {
  let attempt = 0;
  while (true) {
    attempt += 1;
    try {
      return await operation();
    } catch (error) {
      if (attempt >= maxAttempts || !isRetryableSqliteConflict(error)) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 10 * attempt));
    }
  }
}

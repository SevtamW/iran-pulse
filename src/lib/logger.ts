type LogContext = Record<string, unknown> | undefined;

function formatMessage(scope: string, message: string): string {
  return `[iran-pulse:${scope}] ${message}`;
}

export function logInfo(scope: string, message: string, context?: LogContext): void {
  if (context) {
    console.info(formatMessage(scope, message), context);
    return;
  }

  console.info(formatMessage(scope, message));
}

export function logWarn(scope: string, message: string, context?: LogContext): void {
  if (context) {
    console.warn(formatMessage(scope, message), context);
    return;
  }

  console.warn(formatMessage(scope, message));
}

export function logError(scope: string, message: string, context?: LogContext): void {
  if (context) {
    console.error(formatMessage(scope, message), context);
    return;
  }

  console.error(formatMessage(scope, message));
}

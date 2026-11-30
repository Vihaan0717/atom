/**
 * Transport Error Classifier and Circuit Breaker for AEGIS Adaptive Core (Milestone A2.1)
 * 
 * Accurately classifies:
 * - Transport/Network Failures: DNS lookup failure, TCP connection refused/reset, TLS handshake timeout, connection timeout.
 * - HTTP Status Errors: 429 Rate Limit, 502 Bad Gateway, 503 Service Unavailable, 504 Gateway Timeout.
 * - Client / Non-Retryable Errors: 400 Bad Request, 401 Unauthorized, 403 Forbidden, 404 Not Found, Malformed JSON.
 * - Request Aborted / Cancelled: AbortError.
 * 
 * Enforces:
 * - Bounded retry policy with exponential backoff & jitter for idempotent operations (max 2 retries).
 * - Immediate fail-fast without retry for non-idempotent tool executions.
 * - Circuit breaker trips after threshold (e.g. 3 consecutive transport failures), moving state to OPEN
 *   and transitioning tasks to ESCALATION_BLOCKED_NETWORK rather than loop-failing.
 */

export type ErrorClassification =
  | 'DNS_FAILURE'
  | 'TCP_RESET_OR_REFUSED'
  | 'TLS_HANDSHAKE_FAILURE'
  | 'CONNECTION_TIMEOUT'
  | 'RATE_LIMIT_429'
  | 'SERVER_ERROR_5XX'
  | 'CLIENT_ERROR_4XX'
  | 'MALFORMED_RESPONSE'
  | 'REQUEST_CANCELLED'
  | 'UNKNOWN_ERROR';

export interface ClassifiedError {
  classification: ErrorClassification;
  isRetryable: boolean;
  message: string;
  statusCode?: number;
  originalError: unknown;
}

export class TransportClassifier {
  public static classify(err: unknown, statusCode?: number): ClassifiedError {
    const message = err instanceof Error ? err.message : String(err);
    const lower = message.toLowerCase();

    if (err instanceof Error && err.name === 'AbortError') {
      return {
        classification: 'REQUEST_CANCELLED',
        isRetryable: false,
        message: 'Request was cancelled or aborted.',
        statusCode,
        originalError: err,
      };
    }

    if (lower.includes('enotfound') || lower.includes('getaddrinfo')) {
      return {
        classification: 'DNS_FAILURE',
        isRetryable: true,
        message: `DNS resolution failed: ${message}`,
        statusCode,
        originalError: err,
      };
    }

    if (
      lower.includes('econnrefused') ||
      lower.includes('econnreset') ||
      lower.includes('connection reset') ||
      lower.includes('connection refused')
    ) {
      return {
        classification: 'TCP_RESET_OR_REFUSED',
        isRetryable: true,
        message: `TCP connection failed: ${message}`,
        statusCode,
        originalError: err,
      };
    }

    if (lower.includes('tlssocket') || lower.includes('handshake') || lower.includes('ssl')) {
      return {
        classification: 'TLS_HANDSHAKE_FAILURE',
        isRetryable: true,
        message: `TLS handshake error: ${message}`,
        statusCode,
        originalError: err,
      };
    }

    if (lower.includes('etimedout') || lower.includes('timed out') || lower.includes('timeout')) {
      return {
        classification: 'CONNECTION_TIMEOUT',
        isRetryable: true,
        message: `Connection timed out: ${message}`,
        statusCode: statusCode || 504,
        originalError: err,
      };
    }

    if (statusCode === 429 || lower.includes('429') || lower.includes('rate limit')) {
      return {
        classification: 'RATE_LIMIT_429',
        isRetryable: true,
        message: 'Rate limit (HTTP 429) encountered.',
        statusCode: 429,
        originalError: err,
      };
    }

    if (statusCode && statusCode >= 500 && statusCode <= 599) {
      return {
        classification: 'SERVER_ERROR_5XX',
        isRetryable: true,
        message: `Upstream server returned HTTP ${statusCode}.`,
        statusCode,
        originalError: err,
      };
    }

    if (statusCode && statusCode >= 400 && statusCode <= 499) {
      return {
        classification: 'CLIENT_ERROR_4XX',
        isRetryable: false,
        message: `Client error HTTP ${statusCode}.`,
        statusCode,
        originalError: err,
      };
    }

    if (lower.includes('unexpected token') || lower.includes('json') || lower.includes('syntaxerror')) {
      return {
        classification: 'MALFORMED_RESPONSE',
        isRetryable: false,
        message: 'Malformed response payload from provider.',
        statusCode,
        originalError: err,
      };
    }

    return {
      classification: 'UNKNOWN_ERROR',
      isRetryable: false,
      message,
      statusCode,
      originalError: err,
    };
  }
}

export type CircuitBreakerState = 'CLOSED' | 'OPEN' | 'HALF_OPEN';

export interface CircuitBreakerConfig {
  failureThreshold: number; // consecutive failures before OPEN
  cooldownPeriodMs: number; // time to wait before trying HALF_OPEN
  maxRetries: number; // max retries per call (1 or 2)
}

export class ProviderCircuitBreaker {
  private state: CircuitBreakerState = 'CLOSED';
  private consecutiveFailures = 0;
  private lastFailureTimestamp = 0;

  constructor(
    private readonly providerName: string,
    private readonly config: CircuitBreakerConfig = {
      failureThreshold: 3,
      cooldownPeriodMs: 15000,
      maxRetries: 2,
    }
  ) {}

  public getState(): CircuitBreakerState {
    if (this.state === 'OPEN') {
      const elapsed = Date.now() - this.lastFailureTimestamp;
      if (elapsed >= this.config.cooldownPeriodMs) {
        this.state = 'HALF_OPEN';
      }
    }
    return this.state;
  }

  public recordSuccess(): void {
    this.consecutiveFailures = 0;
    this.state = 'CLOSED';
  }

  public recordFailure(err: unknown, statusCode?: number): ClassifiedError {
    const classified = TransportClassifier.classify(err, statusCode);
    this.lastFailureTimestamp = Date.now();
    this.consecutiveFailures++;

    if (this.consecutiveFailures >= this.config.failureThreshold) {
      this.state = 'OPEN';
    }

    return classified;
  }

  public async executeWithBreaker<T>(
    operation: () => Promise<T>,
    isIdempotent: boolean = true
  ): Promise<T> {
    const currentState = this.getState();
    if (currentState === 'OPEN') {
      throw new Error(
        `ESCALATION_BLOCKED_NETWORK: Provider '${this.providerName}' circuit breaker is OPEN due to ${this.consecutiveFailures} consecutive transport failures.`
      );
    }

    const maxAttempts = isIdempotent ? this.config.maxRetries + 1 : 1;
    let lastError: unknown;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const result = await operation();
        this.recordSuccess();
        return result;
      } catch (err) {
        lastError = err;
        const classified = this.recordFailure(err);

        // Fail-fast if non-retryable or non-idempotent or max attempts reached
        if (!classified.isRetryable || !isIdempotent || attempt >= maxAttempts) {
          throw err;
        }

        // Bounded exponential backoff with jitter
        const backoffMs = Math.min(1000 * Math.pow(2, attempt - 1) + Math.random() * 200, 3000);
        await new Promise((resolve) => setTimeout(resolve, backoffMs));
      }
    }

    throw lastError;
  }
}

import type { Attributes } from '@opentelemetry/api'
import type { MetricReader } from '@opentelemetry/sdk-metrics'
import type { NodeOptions } from '@sentry/node'

export interface TelemetryExporterConfig {
  endpoint?: string
  headers?: Record<string, string>
  protocol?: 'http' | 'grpc'
  timeout?: number
  compression?: 'gzip' | 'none'
}

export interface TelemetryInstrumentationConfig {
  pg?: boolean
  undici?: boolean
  ioredis?: boolean
  fs?: boolean
  runtimeNode?: boolean
}

export interface TelemetrySentryConfig {
  dsn?: string
  tracesSampleRate?: number
  /**
   * Custom sampling function. Overrides tracesSampleRate.
   */
  tracesSampler?: NodeOptions['tracesSampler']
  environment?: string
  release?: string
  enableLogs?: boolean
  /**
   * Enable Sentry metrics for low-volume signals. Do not mirror high-volume OpenTelemetry counters.
   */
  enableMetrics?: boolean
  /** Capture local variables in exception stack frames. Defaults to true. */
  includeLocalVariables?: boolean
  /** Hosts that receive Sentry trace headers. Defaults to [] so third-party outbound requests do not receive trace headers. */
  tracePropagationTargets?: NodeOptions['tracePropagationTargets']
  /** Forward events to a local Spotlight sidecar for development. */
  spotlight?: boolean
  /** Tags applied to every event from this process (e.g. cluster.id). */
  tags?: Record<string, string>
  /** Profiling sample rate from 0 to 1. Defaults to 0 (off). */
  profileSessionSampleRate?: number
  /** Event-loop block threshold in milliseconds, or false to disable. Defaults to 1000. */
  eventLoopBlockThreshold?: number | false
  /** Runs after the PII scrubber. Return null to drop the event. */
  beforeSend?: NodeOptions['beforeSend']
}

export interface TelemetryConfig {
  /** Additional local readers, independent of OTLP export configuration. */
  metricReaders?: MetricReader[]
  serviceName?: string
  serviceVersion?: string
  environment?: string
  namespace?: string
  instanceId?: string
  shardId?: string
  diagnosticLogLevel?: 'none' | 'debug'
  enableExport?: boolean
  /** Maximum flush wait on shutdown in milliseconds. Defaults to 10000. */
  shutdownTimeoutMillis?: number
  /** Extra resource attributes. Built-in attributes take precedence on conflict. */
  resourceAttributes?: Attributes
  exporters?: {
    otlp?: TelemetryExporterConfig | TelemetryExporterConfig[]
    traces?: TelemetryExporterConfig | TelemetryExporterConfig[]
    metrics?: TelemetryExporterConfig | TelemetryExporterConfig[]
    logs?: TelemetryExporterConfig | TelemetryExporterConfig[]
  }
  instrumentations?: TelemetryInstrumentationConfig
  sentry?: TelemetrySentryConfig
}

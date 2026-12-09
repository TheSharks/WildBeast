import { context, metrics, trace } from '@opentelemetry/api'
import { logs } from '@opentelemetry/api-logs'
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks'
import {
  InMemoryLogRecordExporter,
  LoggerProvider,
  type ReadableLogRecord,
  SimpleLogRecordProcessor,
} from '@opentelemetry/sdk-logs'
import {
  AggregationTemporality,
  InMemoryMetricExporter,
  MeterProvider,
  PeriodicExportingMetricReader,
  type ResourceMetrics,
} from '@opentelemetry/sdk-metrics'
import {
  InMemorySpanExporter,
  type ReadableSpan,
  SimpleSpanProcessor,
  TracerProvider,
} from '@opentelemetry/sdk-trace'

export interface SpanCapture {
  spans(): ReadableSpan[]
  reset(): void
  shutdown(): Promise<void>
}

/** Install an in-memory tracer. Call before acquiring tracers. */
export function captureSpans(): SpanCapture {
  const exporter = new InMemorySpanExporter()
  const provider = new TracerProvider({
    spanProcessors: [new SimpleSpanProcessor({ exporter })],
  })
  // Allow repeats in one process.
  trace.disable()
  context.disable()
  trace.setGlobalTracerProvider(provider)
  // Without a context manager no span is ever active, so none gets a parent.
  context.setGlobalContextManager(new AsyncLocalStorageContextManager())
  return {
    spans: () => exporter.getFinishedSpans(),
    reset: () => exporter.reset(),
    shutdown: () => provider.shutdown(),
  }
}

export interface LogRecordCapture {
  records(): ReadableLogRecord[]
  reset(): void
  shutdown(): Promise<void>
}

/** Install an in-memory logger. Call before acquiring loggers. */
export function captureLogRecords(): LogRecordCapture {
  const exporter = new InMemoryLogRecordExporter()
  const provider = new LoggerProvider({
    processors: [new SimpleLogRecordProcessor({ exporter })],
  })
  logs.disable()
  logs.setGlobalLoggerProvider(provider)
  return {
    records: () => exporter.getFinishedLogRecords(),
    reset: () => exporter.reset(),
    shutdown: () => provider.shutdown(),
  }
}

export interface MetricCapture {
  /** Force collection of everything gathered so far. */
  collect(): Promise<ResourceMetrics[]>
  reset(): void
  shutdown(): Promise<void>
}

/**
 * Install an in-memory meter. Call before creating instruments. Delta mode reports changes since the last collect(), while cumulative mode retains stopped gauges.
 */
export function captureMetrics(
  temporality: 'cumulative' | 'delta' = 'cumulative',
): MetricCapture {
  const exporter = new InMemoryMetricExporter(
    temporality === 'delta'
      ? AggregationTemporality.DELTA
      : AggregationTemporality.CUMULATIVE,
  )
  const reader = new PeriodicExportingMetricReader({
    exporter,
    // Never auto-export; collect() drives it.
    exportIntervalMillis: 3_600_000,
  })
  const provider = new MeterProvider({ readers: [reader] })
  metrics.disable()
  metrics.setGlobalMeterProvider(provider)
  return {
    async collect() {
      await reader.forceFlush()
      return exporter.getMetrics()
    },
    reset: () => exporter.reset(),
    shutdown: () => provider.shutdown(),
  }
}

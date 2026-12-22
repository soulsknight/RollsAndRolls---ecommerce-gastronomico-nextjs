'use client';

import { useId, useMemo, useState } from 'react';
import { BarChart3, PieChart, TrendingUp } from 'lucide-react';
import type { AnalyticsHistoryDto } from '@/types/api';
import {
  formatCLP,
  ORDER_CHANNEL_LABELS,
  PAYMENT_METHOD_LABELS
} from './admin-labels';

export interface ChartDatum {
  id?: string;
  label: string;
  value: number;
  secondaryLabel?: string;
  color?: string;
}

export interface NiceAxisResult {
  maxTick: number;
  ticks: number[];
}

export interface DoughnutSegment {
  id: string;
  label: string;
  value: number;
  secondaryLabel?: string;
  color: string;
  percent: number;
  startAngle: number;
  endAngle: number;
  isFullCircle: boolean;
}

export interface PlotBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface LinePoint {
  index: number;
  value: number;
  x: number;
  y: number;
}

export interface LineSeriesInput {
  id: string;
  name: string;
  color: string;
  values: number[];
}

export const DEFAULT_CHART_PALETTE: readonly string[] = [
  'var(--color-primary)',
  'var(--color-secondary)',
  'var(--color-accent)',
  '#8B5CF6',
  '#06B6D4',
  '#EC4899',
  '#10B981',
  '#F97316'
];

const CHANNEL_COLOR_MAP: Record<string, string> = {
  WEB: 'var(--color-primary)',
  PRESENCIAL: '#8B5CF6',
  IN_STORE: '#8B5CF6',
  LOCAL: '#8B5CF6',
  WHATSAPP: '#16A34A',
  INSTAGRAM: '#E1306C',
  TELEFONO: '#0891B2'
};

const PAYMENT_COLOR_MAP: Record<string, string> = {
  MERCADOPAGO: 'var(--color-primary)',
  TRANSBANK: 'var(--color-secondary)',
  EFECTIVO: '#16A34A',
  CASH: '#16A34A',
  DEBITO: '#0891B2',
  DEBIT_CARD: '#0891B2',
  CREDITO: 'var(--color-accent)',
  CREDIT_CARD: 'var(--color-accent)',
  TRANSFERENCIA: '#8B5CF6',
  TRANSFER: '#8B5CF6',
  OTRO: '#64748B'
};

const CHANNEL_FALLBACK_LABELS: Record<string, string> = {
  LOCAL: 'En Local',
  OTRO: 'Otro'
};

const PAYMENT_FALLBACK_LABELS: Record<string, string> = {
  CASH: 'Efectivo',
  DEBIT_CARD: 'Tarjeta Débito',
  CREDIT_CARD: 'Tarjeta Crédito',
  TRANSFER: 'Transferencia',
  OTRO: 'Otro'
};

export function resolveChannelLabel(channel: string): string {
  const safeChannel = (channel ?? '').trim();
  const normalized = safeChannel.toUpperCase();
  if (!normalized) {
    return 'Otro';
  }
  const known = (ORDER_CHANNEL_LABELS as Record<string, string | undefined>)[normalized];
  if (known) {
    return known;
  }
  const fallback = CHANNEL_FALLBACK_LABELS[normalized];
  if (fallback) {
    return fallback;
  }
  return safeChannel;
}

export function resolvePaymentLabel(method: string): string {
  const safeMethod = (method ?? '').trim();
  const normalized = safeMethod.toUpperCase();
  if (!normalized) {
    return 'Otro';
  }
  const known = (PAYMENT_METHOD_LABELS as Record<string, string | undefined>)[normalized];
  if (known) {
    return known;
  }
  const fallback = PAYMENT_FALLBACK_LABELS[normalized];
  if (fallback) {
    return fallback;
  }
  return safeMethod;
}

export function computeNiceAxis(
  maxValue: number,
  steps = 4,
  options?: { integerOnly?: boolean }
): NiceAxisResult {
  const safeSteps = Number.isFinite(steps) && steps >= 1 ? Math.floor(steps) : 4;
  if (!Number.isFinite(maxValue) || maxValue <= 0) {
    return {
      maxTick: safeSteps,
      ticks: Array.from({ length: safeSteps + 1 }, (_, index) => index)
    };
  }

  if (options?.integerOnly && maxValue <= safeSteps) {
    const intMax = Math.max(1, Math.ceil(maxValue));
    return {
      maxTick: intMax,
      ticks: Array.from({ length: intMax + 1 }, (_, index) => index)
    };
  }

  const rawStep = maxValue / safeSteps;
  const exponent = Math.floor(Math.log10(rawStep));
  const magnitude = Math.pow(10, exponent);
  const residual = rawStep / magnitude;

  let factor = 10;
  if (residual <= 1) {
    factor = 1;
  } else if (residual <= 2) {
    factor = 2;
  } else if (residual <= 2.5) {
    factor = options?.integerOnly && magnitude < 10 ? 5 : 2.5;
  } else if (residual <= 5) {
    factor = 5;
  }

  let niceStep = factor * magnitude;
  if (options?.integerOnly && Number.isFinite(niceStep) && !Number.isInteger(niceStep)) {
    niceStep = Math.ceil(niceStep);
  }
  let maxTick = Number((niceStep * safeSteps).toPrecision(12));

  if (!Number.isFinite(niceStep) || !Number.isFinite(maxTick)) {
    niceStep = maxValue / safeSteps;
    maxTick = maxValue;
  } else if (maxTick < maxValue) {
    const ceilStep = Math.ceil(maxValue / safeSteps);
    const ceilMax = ceilStep * safeSteps;
    if (Number.isFinite(ceilStep) && Number.isFinite(ceilMax)) {
      niceStep = ceilStep;
      maxTick = ceilMax;
    } else {
      niceStep = maxValue / safeSteps;
      maxTick = maxValue;
    }
  }

  const ticks = Array.from({ length: safeSteps + 1 }, (_, index) => {
    if (index === safeSteps) {
      return maxTick;
    }
    const val = Number((index * niceStep).toPrecision(12));
    return Number.isFinite(val) ? val : index * niceStep;
  });

  return { maxTick, ticks };
}

export function formatCompactAxisValue(value: number, isCurrency: boolean): string {
  if (!Number.isFinite(value)) {
    return isCurrency ? '$0' : '0';
  }
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);

  if (abs >= 1_000_000) {
    const formatted = (abs / 1_000_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${isCurrency ? '$' : ''}${formatted}M`;
  }
  if (abs >= 1_000) {
    const formatted = isCurrency
      ? String(Math.round(abs / 1_000))
      : (abs / 1_000).toFixed(1).replace(/\.0$/, '');
    return `${sign}${isCurrency ? '$' : ''}${formatted}k`;
  }

  const formattedSmall = Number.isInteger(abs)
    ? String(abs)
    : String(Number(abs.toFixed(1)));
  return `${sign}${isCurrency ? '$' : ''}${formattedSmall}`;
}

export function buildDoughnutSegments(
  items: ReadonlyArray<ChartDatum>,
  palette: ReadonlyArray<string> = DEFAULT_CHART_PALETTE
): DoughnutSegment[] {
  const safePalette = palette.length > 0 ? palette : DEFAULT_CHART_PALETTE;
  const positive = items.filter((item) => Number.isFinite(item.value) && item.value > 0);
  if (positive.length === 0) {
    return [];
  }

  const total = positive.reduce((sum, item) => sum + item.value, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return [];
  }

  const isFullCircle = positive.length === 1;
  let currentAngle = -90;

  return positive.map((item, index) => {
    const percent = (item.value / total) * 100;
    const sweep = isFullCircle ? 360 : (item.value / total) * 360;
    const startAngle = currentAngle;
    const endAngle = index === positive.length - 1 ? 270 : currentAngle + sweep;
    currentAngle = endAngle;

    const fallbackColor = safePalette[index % safePalette.length] ?? 'var(--color-primary)';

    return {
      id: item.id ?? `${item.label}-${index}`,
      label: item.label,
      value: item.value,
      secondaryLabel: item.secondaryLabel,
      color: item.color ?? fallbackColor,
      percent,
      startAngle,
      endAngle,
      isFullCircle
    };
  });
}

export function describeDoughnutSlicePath(
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  startAngleDeg: number,
  endAngleDeg: number
): string {
  if (
    !Number.isFinite(cx) ||
    !Number.isFinite(cy) ||
    !Number.isFinite(outerR) ||
    !Number.isFinite(innerR) ||
    !Number.isFinite(startAngleDeg) ||
    !Number.isFinite(endAngleDeg) ||
    outerR <= 0 ||
    innerR < 0 ||
    innerR >= outerR
  ) {
    return '';
  }

  let sweep = endAngleDeg - startAngleDeg;
  if (sweep <= 0) {
    return '';
  }
  if (sweep >= 360) {
    sweep = 359.999;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const startRad = toRad(startAngleDeg);
  const endRad = toRad(startAngleDeg + sweep);

  const outerStartX = cx + outerR * Math.cos(startRad);
  const outerStartY = cy + outerR * Math.sin(startRad);
  const outerEndX = cx + outerR * Math.cos(endRad);
  const outerEndY = cy + outerR * Math.sin(endRad);

  const innerEndX = cx + innerR * Math.cos(endRad);
  const innerEndY = cy + innerR * Math.sin(endRad);
  const innerStartX = cx + innerR * Math.cos(startRad);
  const innerStartY = cy + innerR * Math.sin(startRad);

  const largeArcFlag = sweep > 180 ? 1 : 0;

  return [
    `M ${outerStartX.toFixed(3)} ${outerStartY.toFixed(3)}`,
    `A ${outerR.toFixed(3)} ${outerR.toFixed(3)} 0 ${largeArcFlag} 1 ${outerEndX.toFixed(3)} ${outerEndY.toFixed(3)}`,
    `L ${innerEndX.toFixed(3)} ${innerEndY.toFixed(3)}`,
    `A ${innerR.toFixed(3)} ${innerR.toFixed(3)} 0 ${largeArcFlag} 0 ${innerStartX.toFixed(3)} ${innerStartY.toFixed(3)}`,
    'Z'
  ].join(' ');
}

export function buildLinePoints(
  values: ReadonlyArray<number>,
  plotBox: PlotBox,
  maxTick: number
): LinePoint[] {
  if (values.length === 0) {
    return [];
  }

  const safeMax = Number.isFinite(maxTick) && maxTick > 0 ? maxTick : 1;
  const safeWidth = Number.isFinite(plotBox.width) && plotBox.width > 0 ? plotBox.width : 1;
  const safeHeight = Number.isFinite(plotBox.height) && plotBox.height > 0 ? plotBox.height : 1;
  const safeLeft = Number.isFinite(plotBox.left) ? plotBox.left : 0;
  const safeTop = Number.isFinite(plotBox.top) ? plotBox.top : 0;

  return values.map((rawValue, index) => {
    const cleanValue = Number.isFinite(rawValue) ? Math.max(0, rawValue) : 0;
    const x =
      values.length === 1
        ? safeLeft + safeWidth / 2
        : safeLeft + (index / (values.length - 1)) * safeWidth;
    const ratio = Math.min(1, cleanValue / safeMax);
    const y = safeTop + safeHeight - ratio * safeHeight;

    return {
      index,
      value: cleanValue,
      x: Number(x.toFixed(2)),
      y: Number(y.toFixed(2))
    };
  });
}

export function buildLinearPath(points: ReadonlyArray<{ x: number; y: number }>): string {
  const valid = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  const first = valid[0];
  if (!first) {
    return '';
  }
  if (valid.length === 1) {
    return `M ${first.x.toFixed(2)} ${first.y.toFixed(2)}`;
  }

  return valid
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');
}

export function buildAreaPath(
  points: ReadonlyArray<{ x: number; y: number }>,
  baselineY: number
): string {
  if (points.length < 2 || !Number.isFinite(baselineY)) {
    return '';
  }
  const valid = points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y));
  const first = valid[0];
  const last = valid[valid.length - 1];
  if (!first || !last || valid.length < 2) {
    return '';
  }

  const lineSegments = valid
    .map((point) => `L ${point.x.toFixed(2)} ${point.y.toFixed(2)}`)
    .join(' ');

  return `M ${first.x.toFixed(2)} ${baselineY.toFixed(2)} ${lineSegments} L ${last.x.toFixed(2)} ${baselineY.toFixed(2)} Z`;
}

function formatShortXAxisLabel(raw: string): string {
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (isoMatch) {
    const day = isoMatch[3];
    const month = isoMatch[2];
    if (day && month) {
      return `${day}/${month}`;
    }
  }
  if (raw.length > 12) {
    return `${raw.slice(0, 11)}…`;
  }
  return raw;
}

function formatChartValue(value: number, isCurrency: boolean): string {
  return isCurrency ? formatCLP(value) : Math.round(value).toLocaleString('es-CL');
}

function ChartCardShell({
  title,
  subtitle,
  tooltipText,
  children
}: {
  title: string;
  subtitle?: string;
  tooltipText?: string | null;
  children: React.ReactNode;
}) {
  return (
    <figure className="flex flex-col rounded-[var(--radius-lg)] border border-[var(--border-color)] bg-[var(--bg-surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-sm font-bold text-[var(--text-main)] sm:text-base">{title}</h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">{subtitle}</p>
          )}
        </div>
        <div
          aria-live="polite"
          className="min-h-[26px] max-w-full rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/70 px-2.5 py-1 text-[11px] font-semibold text-[var(--text-main)]"
        >
          {tooltipText || 'Pasa el cursor o enfoca para ver detalle'}
        </div>
      </div>
      <div className="flex-1">{children}</div>
    </figure>
  );
}

function ChartEmptyState({
  message,
  icon = 'bar'
}: {
  message: string;
  icon?: 'bar' | 'line' | 'pie';
}) {
  const Icon = icon === 'pie' ? PieChart : icon === 'line' ? TrendingUp : BarChart3;
  return (
    <div className="flex min-h-[220px] flex-col items-center justify-center gap-2.5 rounded-[var(--radius-md)] border border-dashed border-[var(--border-color)] bg-[var(--bg-elevated)]/35 px-4 py-8 text-center">
      <Icon className="h-8 w-8 text-[var(--text-muted)] opacity-75" aria-hidden="true" />
      <p className="max-w-xs text-xs font-medium text-[var(--text-muted)] sm:text-sm">{message}</p>
    </div>
  );
}

export function SvgVerticalBarChart({
  title,
  subtitle,
  items,
  isCurrency = false,
  emptyMessage = 'Sin datos registrados para este período.',
  ariaLabel,
  barColor = 'var(--color-primary)',
  useMultiColor = false
}: {
  title: string;
  subtitle?: string;
  items: ReadonlyArray<ChartDatum>;
  isCurrency?: boolean;
  emptyMessage?: string;
  ariaLabel?: string;
  barColor?: string;
  useMultiColor?: boolean;
}) {
  const titleId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasPositiveData = useMemo(
    () => items.some((item) => Number.isFinite(item.value) && item.value > 0),
    [items]
  );

  const maxValue = useMemo(() => {
    let max = 0;
    for (const item of items) {
      if (Number.isFinite(item.value) && item.value > max) {
        max = item.value;
      }
    }
    return max;
  }, [items]);

  const { maxTick, ticks } = useMemo(
    () => computeNiceAxis(maxValue, 4, { integerOnly: !isCurrency }),
    [maxValue, isCurrency]
  );

  const activeItem = activeIndex !== null ? items[activeIndex] : undefined;
  const tooltipText = activeItem
    ? `${activeItem.label}: ${formatChartValue(activeItem.value, isCurrency)}${
        activeItem.secondaryLabel ? ` (${activeItem.secondaryLabel})` : ''
      }`
    : null;

  if (items.length === 0 || !hasPositiveData) {
    return (
      <ChartCardShell title={title} subtitle={subtitle} tooltipText={null}>
        <ChartEmptyState message={emptyMessage} icon="bar" />
      </ChartCardShell>
    );
  }

  const viewWidth = 560;
  const viewHeight = 260;
  const plotLeft = 64;
  const plotTop = 18;
  const plotWidth = 480;
  const plotHeight = 196;
  const baselineY = plotTop + plotHeight;
  const slotWidth = plotWidth / items.length;
  const barWidth = Math.min(48, Math.max(12, slotWidth * 0.6));
  const labelStride = items.length > 10 ? 2 : 1;

  return (
    <ChartCardShell title={title} subtitle={subtitle} tooltipText={tooltipText}>
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${viewWidth} ${viewHeight}`}
          role="img"
          aria-labelledby={titleId}
          aria-label={ariaLabel ?? title}
          preserveAspectRatio="xMidYMid meet"
          className="h-[230px] w-full overflow-visible"
        >
          <title id={titleId}>{ariaLabel ?? title}</title>

          {ticks.map((tickValue, tickIdx) => {
            const ratio = maxTick > 0 ? tickValue / maxTick : 0;
            const y = baselineY - ratio * plotHeight;
            return (
              <g key={`y-${tickIdx}`}>
                <line
                  x1={plotLeft}
                  y1={y}
                  x2={plotLeft + plotWidth}
                  y2={y}
                  stroke="var(--border-color)"
                  strokeWidth={1}
                  strokeDasharray={tickIdx === 0 ? undefined : '3 3'}
                />
                <text
                  x={plotLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--text-muted)"
                >
                  {formatCompactAxisValue(tickValue, isCurrency)}
                </text>
              </g>
            );
          })}

          {items.map((item, index) => {
            const safeVal = Number.isFinite(item.value) ? Math.max(0, item.value) : 0;
            const rawHeight = maxTick > 0 ? (safeVal / maxTick) * plotHeight : 0;
            const barHeight = safeVal > 0 ? Math.max(4, rawHeight) : 0;
            const centerX = plotLeft + slotWidth * (index + 0.5);
            const barX = centerX - barWidth / 2;
            const barY = baselineY - barHeight;
            const fill =
              item.color ??
              (useMultiColor
                ? (DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length] ?? barColor)
                : barColor);
            const isActive = activeIndex === index;
            const lastIdx = items.length - 1;
            const minGapToLast = labelStride > 1 ? Math.max(1, Math.floor(labelStride / 2)) : 0;
            const showXLabel =
              index === lastIdx ||
              (index % labelStride === 0 && lastIdx - index > minGapToLast);
            const formattedVal = formatChartValue(safeVal, isCurrency);

            return (
              <g
                key={item.id ?? `${item.label}-${index}`}
                tabIndex={0}
                role="button"
                aria-label={`${item.label}: ${formattedVal}`}
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                onClick={() => setActiveIndex((prev) => (prev === index ? null : index))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveIndex((prev) => (prev === index ? null : index));
                  }
                }}
                className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-primary-text)]"
              >
                <rect
                  x={plotLeft + slotWidth * index}
                  y={plotTop}
                  width={slotWidth}
                  height={plotHeight}
                  fill="transparent"
                />
                <rect
                  x={barX}
                  y={barY}
                  width={barWidth}
                  height={barHeight}
                  rx={6}
                  fill={fill}
                  fillOpacity={activeIndex === null || isActive ? 0.92 : 0.45}
                  stroke={isActive ? 'var(--text-main)' : 'none'}
                  strokeWidth={isActive ? 1.5 : 0}
                />
                {barHeight === 0 && isActive && (
                  <rect
                    x={barX}
                    y={baselineY - 2}
                    width={barWidth}
                    height={2}
                    rx={1}
                    fill="var(--text-main)"
                  />
                )}
                {showXLabel && (
                  <text
                    x={centerX}
                    y={baselineY + 18}
                    textAnchor="middle"
                    fontSize="11"
                    fontWeight={isActive ? 700 : 500}
                    fill={isActive ? 'var(--text-main)' : 'var(--text-muted)'}
                  >
                    {formatShortXAxisLabel(item.label)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>
    </ChartCardShell>
  );
}

export function SvgHorizontalBarChart({
  title,
  subtitle,
  items,
  isCurrency = false,
  emptyMessage = 'Sin datos registrados para este período.',
  ariaLabel,
  barColor = 'var(--color-primary)'
}: {
  title: string;
  subtitle?: string;
  items: ReadonlyArray<ChartDatum>;
  isCurrency?: boolean;
  emptyMessage?: string;
  ariaLabel?: string;
  barColor?: string;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const hasPositiveData = useMemo(
    () => items.some((item) => Number.isFinite(item.value) && item.value > 0),
    [items]
  );

  const maxValue = useMemo(() => {
    let max = 0;
    for (const item of items) {
      if (Number.isFinite(item.value) && item.value > max) {
        max = item.value;
      }
    }
    return max > 0 ? max : 1;
  }, [items]);

  const activeItem = activeIndex !== null ? items[activeIndex] : undefined;
  const tooltipText = activeItem
    ? `${activeItem.label}: ${formatChartValue(activeItem.value, isCurrency)}${
        activeItem.secondaryLabel ? ` · ${activeItem.secondaryLabel}` : ''
      }`
    : null;

  if (items.length === 0 || !hasPositiveData) {
    return (
      <ChartCardShell title={title} subtitle={subtitle} tooltipText={null}>
        <ChartEmptyState message={emptyMessage} icon="bar" />
      </ChartCardShell>
    );
  }

  return (
    <ChartCardShell title={title} subtitle={subtitle} tooltipText={tooltipText}>
      <ul
        aria-label={ariaLabel ?? title}
        className="flex min-h-[220px] flex-col justify-center gap-3"
      >
        {items.map((item, index) => {
          const safeVal = Number.isFinite(item.value) ? Math.max(0, item.value) : 0;
          const pct = safeVal > 0 ? Math.max(4, Math.min(100, (safeVal / maxValue) * 100)) : 0;
          const fill = item.color ?? barColor;
          const isActive = activeIndex === index;
          const formattedValue = formatChartValue(safeVal, isCurrency);

          return (
            <li key={item.id ?? `${item.label}-${index}`}>
              <button
                type="button"
                onMouseEnter={() => setActiveIndex(index)}
                onMouseLeave={() => setActiveIndex(null)}
                onFocus={() => setActiveIndex(index)}
                onBlur={() => setActiveIndex(null)}
                onClick={() => setActiveIndex((prev) => (prev === index ? null : index))}
                aria-label={`${item.label}: ${formattedValue}${
                  item.secondaryLabel ? ` (${item.secondaryLabel})` : ''
                }`}
                className={`min-h-[44px] w-full rounded-[var(--radius-sm)] px-2 py-1.5 text-left transition-colors ${
                  isActive ? 'bg-[var(--bg-elevated)]/80' : 'hover:bg-[var(--bg-elevated)]/45'
                }`}
              >
                <div className="mb-1 flex items-baseline justify-between gap-2 text-xs">
                  <span className="truncate font-semibold text-[var(--text-main)]">
                    {item.label}
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-[var(--text-main)]">
                    {formattedValue}
                    {item.secondaryLabel && (
                      <span className="ml-1.5 font-medium text-[var(--text-muted)]">
                        ({item.secondaryLabel})
                      </span>
                    )}
                  </span>
                </div>
                <svg
                  viewBox="0 0 240 10"
                  role="img"
                  aria-label={`${item.label}: ${formattedValue}`}
                  preserveAspectRatio="none"
                  className="h-2.5 w-full overflow-hidden rounded-full"
                >
                  <title>{`${item.label}: ${formattedValue}`}</title>
                  <rect
                    x={0}
                    y={0}
                    width={240}
                    height={10}
                    rx={5}
                    fill="var(--bg-elevated)"
                  />
                  {pct > 0 && (
                    <rect
                      x={0}
                      y={0}
                      width={Number(((pct / 100) * 240).toFixed(2))}
                      height={10}
                      rx={5}
                      fill={fill}
                    />
                  )}
                </svg>
              </button>
            </li>
          );
        })}
      </ul>
    </ChartCardShell>
  );
}

export function SvgLineChart({
  title,
  subtitle,
  labels,
  series,
  isCurrency = false,
  emptyMessage = 'Sin datos registrados para este período.',
  ariaLabel,
  showAreaWhenSingle = true
}: {
  title: string;
  subtitle?: string;
  labels: ReadonlyArray<string>;
  series: ReadonlyArray<LineSeriesInput>;
  isCurrency?: boolean;
  emptyMessage?: string;
  ariaLabel?: string;
  showAreaWhenSingle?: boolean;
}) {
  const titleId = useId();
  const [activeTarget, setActiveTarget] = useState<{
    seriesIndex: number;
    pointIndex: number;
  } | null>(null);

  const hasPositiveData = useMemo(
    () =>
      series.some((entry) =>
        entry.values.some((val) => Number.isFinite(val) && val > 0)
      ),
    [series]
  );

  const maxValue = useMemo(() => {
    let max = 0;
    for (const entry of series) {
      for (const value of entry.values) {
        if (Number.isFinite(value) && value > max) {
          max = value;
        }
      }
    }
    return max;
  }, [series]);

  const { maxTick, ticks } = useMemo(
    () => computeNiceAxis(maxValue, 4, { integerOnly: !isCurrency }),
    [maxValue, isCurrency]
  );

  const plotBox: PlotBox = useMemo(
    () => ({
      left: 64,
      top: 18,
      width: 476,
      height: 196
    }),
    []
  );
  const baselineY = plotBox.top + plotBox.height;

  const computedSeries = useMemo(
    () =>
      series.map((entry) => {
        const alignedValues = labels.map((_, idx) => entry.values[idx] ?? 0);
        const points = buildLinePoints(alignedValues, plotBox, maxTick);
        return {
          ...entry,
          points,
          linePath: buildLinearPath(points),
          areaPath:
            series.length === 1 && showAreaWhenSingle
              ? buildAreaPath(points, baselineY)
              : ''
        };
      }),
    [series, labels, plotBox, maxTick, showAreaWhenSingle, baselineY]
  );

  const activeSeries =
    activeTarget !== null ? computedSeries[activeTarget.seriesIndex] : undefined;
  const activePoint =
    activeSeries && activeTarget !== null
      ? activeSeries.points[activeTarget.pointIndex]
      : undefined;
  const activeLabel =
    activeTarget !== null ? labels[activeTarget.pointIndex] ?? '' : '';

  const tooltipText =
    activeSeries && activePoint
      ? `${activeSeries.name} · ${formatShortXAxisLabel(activeLabel)}: ${formatChartValue(
          activePoint.value,
          isCurrency
        )}`
      : null;

  if (labels.length === 0 || series.length === 0 || !hasPositiveData) {
    return (
      <ChartCardShell title={title} subtitle={subtitle} tooltipText={null}>
        <ChartEmptyState message={emptyMessage} icon="line" />
      </ChartCardShell>
    );
  }

  const maxXTicks = 6;
  const stride = labels.length > maxXTicks ? Math.ceil(labels.length / maxXTicks) : 1;

  return (
    <ChartCardShell title={title} subtitle={subtitle} tooltipText={tooltipText}>
      {computedSeries.length > 1 && (
        <div className="mb-2 flex flex-wrap gap-2">
          {computedSeries.map((entry, sIdx) => (
            <span
              key={entry.id}
              className="inline-flex items-center gap-1.5 rounded-[var(--radius-full)] border border-[var(--border-color)] bg-[var(--bg-elevated)]/55 px-2.5 py-0.5 text-[11px] font-semibold text-[var(--text-main)]"
            >
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: entry.color }}
                aria-hidden="true"
              />
              <span>{entry.name}</span>
              {activeTarget?.seriesIndex === sIdx && activePoint && (
                <span className="font-bold text-[var(--color-primary-text)]">
                  {formatChartValue(activePoint.value, isCurrency)}
                </span>
              )}
            </span>
          ))}
        </div>
      )}

      <div className="w-full overflow-hidden">
        <svg
          viewBox="0 0 560 260"
          role="img"
          aria-labelledby={titleId}
          aria-label={ariaLabel ?? title}
          preserveAspectRatio="xMidYMid meet"
          className="h-[230px] w-full overflow-visible"
        >
          <title id={titleId}>{ariaLabel ?? title}</title>

          {ticks.map((tickValue, tickIdx) => {
            const ratio = maxTick > 0 ? tickValue / maxTick : 0;
            const y = baselineY - ratio * plotBox.height;
            return (
              <g key={`line-y-${tickIdx}`}>
                <line
                  x1={plotBox.left}
                  y1={y}
                  x2={plotBox.left + plotBox.width}
                  y2={y}
                  stroke="var(--border-color)"
                  strokeWidth={1}
                  strokeDasharray={tickIdx === 0 ? undefined : '3 3'}
                />
                <text
                  x={plotBox.left - 8}
                  y={y + 4}
                  textAnchor="end"
                  fontSize="11"
                  fill="var(--text-muted)"
                >
                  {formatCompactAxisValue(tickValue, isCurrency)}
                </text>
              </g>
            );
          })}

          {computedSeries.map((entry) =>
            entry.areaPath ? (
              <path
                key={`area-${entry.id}`}
                d={entry.areaPath}
                fill={entry.color}
                fillOpacity={0.14}
              />
            ) : null
          )}

          {computedSeries.map((entry) =>
            entry.linePath && entry.points.length > 1 ? (
              <path
                key={`path-${entry.id}`}
                d={entry.linePath}
                fill="none"
                stroke={entry.color}
                strokeWidth={2.75}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null
          )}

          {labels.map((label, idx) => {
            const firstSeriesPoints = computedSeries[0]?.points;
            const point = firstSeriesPoints?.[idx];
            if (!point) {
              return null;
            }
            const lastIdx = labels.length - 1;
            const minGapToLast = stride > 1 ? Math.max(1, Math.floor(stride / 2)) : 0;
            const showLabel =
              idx === lastIdx ||
              (idx % stride === 0 && lastIdx - idx > minGapToLast);
            if (!showLabel) {
              return null;
            }
            return (
              <text
                key={`x-${label}-${idx}`}
                x={point.x}
                y={baselineY + 20}
                textAnchor="middle"
                fontSize="11"
                fill="var(--text-muted)"
              >
                {formatShortXAxisLabel(label)}
              </text>
            );
          })}

          {computedSeries.map((entry, sIdx) =>
            entry.points.map((point, pIdx) => {
              const isActive =
                activeTarget?.seriesIndex === sIdx && activeTarget.pointIndex === pIdx;
              const rawLabel = labels[pIdx] ?? '';
              const formattedVal = formatChartValue(point.value, isCurrency);

              return (
                <g
                  key={`pt-${entry.id}-${pIdx}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`${entry.name} ${rawLabel}: ${formattedVal}`}
                  onMouseEnter={() => setActiveTarget({ seriesIndex: sIdx, pointIndex: pIdx })}
                  onMouseLeave={() => setActiveTarget(null)}
                  onFocus={() => setActiveTarget({ seriesIndex: sIdx, pointIndex: pIdx })}
                  onBlur={() => setActiveTarget(null)}
                  onClick={() =>
                    setActiveTarget((prev) =>
                      prev?.seriesIndex === sIdx && prev.pointIndex === pIdx
                        ? null
                        : { seriesIndex: sIdx, pointIndex: pIdx }
                    )
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveTarget((prev) =>
                        prev?.seriesIndex === sIdx && prev.pointIndex === pIdx
                          ? null
                          : { seriesIndex: sIdx, pointIndex: pIdx }
                      );
                    }
                  }}
                  className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-primary-text)]"
                >
                  <circle cx={point.x} cy={point.y} r={12} fill="transparent" />
                  <circle
                    cx={point.x}
                    cy={point.y}
                    r={isActive ? 6 : entry.points.length === 1 ? 5.5 : 3.5}
                    fill={isActive ? 'var(--bg-surface)' : entry.color}
                    stroke={entry.color}
                    strokeWidth={isActive ? 2.5 : 1.5}
                  />
                </g>
              );
            })
          )}
        </svg>
      </div>
    </ChartCardShell>
  );
}

export function SvgDoughnutChart({
  title,
  subtitle,
  items,
  isCurrency = false,
  emptyMessage = 'Sin datos registrados para este período.',
  ariaLabel,
  centerLabel = 'Total'
}: {
  title: string;
  subtitle?: string;
  items: ReadonlyArray<ChartDatum>;
  isCurrency?: boolean;
  emptyMessage?: string;
  ariaLabel?: string;
  centerLabel?: string;
}) {
  const titleId = useId();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const segments = useMemo(() => buildDoughnutSegments(items), [items]);
  const totalValue = useMemo(
    () => segments.reduce((sum, seg) => sum + seg.value, 0),
    [segments]
  );

  const activeSegment = activeIndex !== null ? segments[activeIndex] : undefined;
  const tooltipText = activeSegment
    ? `${activeSegment.label}: ${formatChartValue(activeSegment.value, isCurrency)} (${activeSegment.percent.toFixed(1)}%)`
    : null;

  if (segments.length === 0 || totalValue <= 0) {
    return (
      <ChartCardShell title={title} subtitle={subtitle} tooltipText={null}>
        <ChartEmptyState message={emptyMessage} icon="pie" />
      </ChartCardShell>
    );
  }

  const cx = 100;
  const cy = 100;
  const outerR = 84;
  const innerR = 54;
  const centerPrimaryText = activeSegment
    ? `${activeSegment.percent.toFixed(1)}%`
    : formatCompactAxisValue(totalValue, isCurrency);
  const centerSubText = activeSegment ? activeSegment.label : centerLabel;

  return (
    <ChartCardShell title={title} subtitle={subtitle} tooltipText={tooltipText}>
      <div className="flex min-h-[220px] flex-col items-center gap-4 sm:flex-row sm:items-center">
        <div className="w-[180px] shrink-0 sm:w-[196px]">
          <svg
            viewBox="0 0 200 200"
            role="img"
            aria-labelledby={titleId}
            aria-label={ariaLabel ?? title}
            preserveAspectRatio="xMidYMid meet"
            className="h-auto w-full"
          >
            <title id={titleId}>{ariaLabel ?? title}</title>

            {segments.map((segment, index) => {
              const isActive = activeIndex === index;
              const formattedVal = formatChartValue(segment.value, isCurrency);
              const sliceLabel = `${segment.label}: ${formattedVal} (${segment.percent.toFixed(1)}%)`;

              if (segment.isFullCircle) {
                return (
                  <g
                    key={segment.id}
                    tabIndex={0}
                    role="button"
                    aria-label={sliceLabel}
                    onMouseEnter={() => setActiveIndex(index)}
                    onMouseLeave={() => setActiveIndex(null)}
                    onFocus={() => setActiveIndex(index)}
                    onBlur={() => setActiveIndex(null)}
                    onClick={() => setActiveIndex((prev) => (prev === index ? null : index))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveIndex((prev) => (prev === index ? null : index));
                      }
                    }}
                    className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-primary-text)]"
                  >
                    <circle
                      cx={cx}
                      cy={cy}
                      r={(outerR + innerR) / 2}
                      fill="none"
                      stroke={segment.color}
                      strokeOpacity={activeIndex === null || isActive ? 0.94 : 0.45}
                      strokeWidth={isActive ? outerR - innerR + 4 : outerR - innerR}
                    />
                  </g>
                );
              }

              const pathD = describeDoughnutSlicePath(
                cx,
                cy,
                isActive ? outerR + 3 : outerR,
                innerR,
                segment.startAngle,
                segment.endAngle
              );
              if (!pathD) {
                return null;
              }

              return (
                <g
                  key={segment.id}
                  tabIndex={0}
                  role="button"
                  aria-label={sliceLabel}
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={() => setActiveIndex((prev) => (prev === index ? null : index))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setActiveIndex((prev) => (prev === index ? null : index));
                    }
                  }}
                  className="cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--color-primary-text)]"
                >
                  <path
                    d={pathD}
                    fill={segment.color}
                    fillOpacity={activeIndex === null || isActive ? 0.94 : 0.45}
                    stroke="var(--bg-surface)"
                    strokeWidth={2}
                  />
                </g>
              );
            })}

            <text
              x={cx}
              y={cy - 4}
              textAnchor="middle"
              fontSize="16"
              fontWeight="800"
              fill="var(--text-main)"
            >
              {centerPrimaryText}
            </text>
            <text
              x={cx}
              y={cy + 15}
              textAnchor="middle"
              fontSize="10.5"
              fontWeight="600"
              fill="var(--text-muted)"
            >
              {centerSubText.length > 16 ? `${centerSubText.slice(0, 15)}…` : centerSubText}
            </text>
          </svg>
        </div>

        <ul className="w-full min-w-0 flex-1 space-y-1.5">
          {segments.map((segment, index) => {
            const isActive = activeIndex === index;
            const formattedVal = formatChartValue(segment.value, isCurrency);
            return (
              <li key={segment.id}>
                <button
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onMouseLeave={() => setActiveIndex(null)}
                  onFocus={() => setActiveIndex(index)}
                  onBlur={() => setActiveIndex(null)}
                  onClick={() => setActiveIndex((prev) => (prev === index ? null : index))}
                  className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-[var(--radius-sm)] px-2.5 py-1.5 text-left text-xs transition-colors ${
                    isActive
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-main)]'
                      : 'hover:bg-[var(--bg-elevated)]/60 text-[var(--text-main)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: segment.color }}
                      aria-hidden="true"
                    />
                    <span className="truncate font-semibold">{segment.label}</span>
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-[var(--text-main)]">
                    {formattedVal}
                    <span className="ml-1.5 font-medium text-[var(--text-muted)]">
                      {segment.percent.toFixed(0)}%
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </ChartCardShell>
  );
}

export interface AnalyticsChartsProps {
  data: AnalyticsHistoryDto;
  superMode: boolean;
  isTenantAdminUser: boolean;
}

export function AnalyticsCharts({
  data,
  superMode,
  isTenantAdminUser
}: AnalyticsChartsProps) {
  const branchRevenueItems = useMemo<ChartDatum[]>(
    () =>
      (data.revenueByBranch ?? []).map((branch, index) => ({
        id: branch.branchId || `branch-${index}`,
        label: branch.commune || branch.branchName || `Sucursal ${index + 1}`,
        value: branch.revenueCLP,
        secondaryLabel: `${branch.ordersCount} pedidos`,
        color: DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length]
      })),
    [data.revenueByBranch]
  );

  const deliverySplitItems = useMemo<ChartDatum[]>(() => {
    const deliveryCount = data.deliverySplit?.deliveryCount ?? 0;
    const pickupCount = data.deliverySplit?.pickupCount ?? 0;
    return [
      {
        id: 'delivery',
        label: 'Delivery',
        value: deliveryCount,
        color: 'var(--color-primary)'
      },
      {
        id: 'pickup',
        label: 'Retiro en Local',
        value: pickupCount,
        color: 'var(--color-secondary)'
      }
    ];
  }, [data.deliverySplit]);

  const timelineSeries = useMemo<LineSeriesInput[]>(() => {
    const byBranchEntries = Object.entries(data.dailySeries?.byBranchSeries ?? {});
    if (superMode && byBranchEntries.length > 0) {
      return byBranchEntries.map(([commune, values], index) => ({
        id: `branch-series-${commune}`,
        name: commune,
        color: DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length] ?? 'var(--color-primary)',
        values: Array.isArray(values) ? values : []
      }));
    }

    return [
      {
        id: 'total-sales',
        name: 'Ventas Totales',
        color: 'var(--color-primary)',
        values: data.dailySeries?.totalSeries ?? []
      }
    ];
  }, [data.dailySeries, superMode]);

  const hourlyItems = useMemo<ChartDatum[]>(() => {
    const labels = data.hourlyDistribution?.labels ?? [];
    const counts = data.hourlyDistribution?.counts ?? [];
    return labels.map((label, index) => ({
      id: `hour-${label}`,
      label,
      value: counts[index] ?? 0,
      color: 'var(--color-secondary-light)'
    }));
  }, [data.hourlyDistribution]);

  const hourlyLineSeries = useMemo<LineSeriesInput[]>(
    () => [
      {
        id: 'hourly-orders',
        name: 'Pedidos',
        color: 'var(--color-secondary-light)',
        values: data.hourlyDistribution?.counts ?? []
      }
    ],
    [data.hourlyDistribution]
  );

  const topProductsItems = useMemo<ChartDatum[]>(
    () =>
      (data.topProducts ?? []).slice(0, 5).map((product, index) => ({
        id: `product-${index}-${product.productName}`,
        label: product.productName,
        value: product.quantitySold,
        secondaryLabel: formatCLP(product.revenueCLP),
        color: DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length]
      })),
    [data.topProducts]
  );

  const channelItems = useMemo<ChartDatum[]>(
    () =>
      (data.revenueByChannel ?? []).map((entry, index) => {
        const key = (entry.channel ?? '').trim().toUpperCase();
        return {
          id: `channel-${key || index}`,
          label: resolveChannelLabel(entry.channel ?? ''),
          value: entry.revenueCLP,
          secondaryLabel: `${entry.ordersCount} pedidos`,
          color:
            CHANNEL_COLOR_MAP[key] ??
            DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length]
        };
      }),
    [data.revenueByChannel]
  );

  const paymentItems = useMemo<ChartDatum[]>(
    () =>
      (data.revenueByPaymentMethod ?? []).map((entry, index) => {
        const key = (entry.paymentMethod ?? '').trim().toUpperCase();
        return {
          id: `payment-${key || index}`,
          label: resolvePaymentLabel(entry.paymentMethod ?? ''),
          value: entry.revenueCLP,
          secondaryLabel: `${entry.ordersCount} pedidos`,
          color:
            PAYMENT_COLOR_MAP[key] ??
            DEFAULT_CHART_PALETTE[index % DEFAULT_CHART_PALETTE.length]
        };
      }),
    [data.revenueByPaymentMethod]
  );

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
      {superMode ? (
        <SvgVerticalBarChart
          title="Comparativa de Ingresos por Sucursal ($ CLP)"
          subtitle="Consolidado de ventas pagadas por local"
          items={branchRevenueItems}
          isCurrency
          useMultiColor
          emptyMessage="Sin ingresos por sucursal en el período seleccionado."
        />
      ) : (
        <SvgDoughnutChart
          title="Proporción Delivery vs. Retiro en Local"
          subtitle="Distribución de modalidades en pedidos pagados"
          items={deliverySplitItems}
          isCurrency={false}
          centerLabel="Pedidos"
          emptyMessage="Sin pedidos completados o pagados para calcular proporción."
        />
      )}

      <SvgLineChart
        title="Evolución Diaria de Ventas ($ CLP)"
        subtitle={
          superMode
            ? 'Tendencia diaria comparada por sucursal'
            : 'Tendencia diaria de recaudación del período'
        }
        labels={data.dailySeries?.labels ?? []}
        series={timelineSeries}
        isCurrency
        emptyMessage="Sin ventas pagadas en el rango de fechas seleccionado."
      />

      {isTenantAdminUser ? (
        <SvgVerticalBarChart
          title="Pedidos por Franja Horaria (Horas Punta Cocina)"
          subtitle="Volumen total de pedidos ingresados entre 11:00 y 23:00"
          items={hourlyItems}
          isCurrency={false}
          barColor="var(--color-secondary-light)"
          emptyMessage="Sin pedidos registrados en las franjas horarias."
        />
      ) : (
        <SvgLineChart
          title="Pedidos por Franja Horaria (Horas Punta Cocina)"
          subtitle="Volumen total de pedidos ingresados entre 11:00 y 23:00"
          labels={data.hourlyDistribution?.labels ?? []}
          series={hourlyLineSeries}
          isCurrency={false}
          emptyMessage="Sin pedidos registrados en las franjas horarias."
        />
      )}

      <SvgHorizontalBarChart
        title="Top Productos Más Vendidos"
        subtitle="Top 5 productos por unidades vendidas (pedidos pagados)"
        items={topProductsItems}
        isCurrency={false}
        barColor="var(--color-primary)"
        emptyMessage="Sin ventas de productos registradas en este período."
      />

      <SvgDoughnutChart
        title="Ingresos por Canal de Venta"
        subtitle="Participación de tienda web y canales presenciales/asistidos"
        items={channelItems}
        isCurrency
        centerLabel="Ingresos"
        emptyMessage="Sin ingresos por canal de venta en este período."
      />

      <SvgDoughnutChart
        title="Ingresos por Medio de Pago"
        subtitle="Distribución de recaudación según pasarela o medio presencial"
        items={paymentItems}
        isCurrency
        centerLabel="Recaudado"
        emptyMessage="Sin ingresos por medio de pago en este período."
      />
    </div>
  );
}

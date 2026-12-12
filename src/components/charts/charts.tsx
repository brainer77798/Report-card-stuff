'use client';

import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/feedback';
import { BarChart3 } from 'lucide-react';

export const CHART_COLORS = [
  'var(--chart-1)',
  'var(--chart-2)',
  'var(--chart-3)',
  'var(--chart-4)',
  'var(--chart-5)',
  'var(--chart-6)',
] as const;

const axisStyle = { fill: 'var(--muted-foreground)', fontSize: 12 } as const;
const tooltipStyle = {
  background: 'var(--popover)',
  border: '1px solid var(--border)',
  borderRadius: 10,
  fontSize: 12,
  color: 'var(--popover-foreground)',
} as const;

interface ChartFrameProps {
  title: string;
  description?: string;
  empty: boolean;
  emptyText?: string;
  height?: number;
  children: React.ReactElement;
  /** Accessible text summary of the chart for screen readers. */
  summary: string;
}

function ChartFrame({
  title,
  description,
  empty,
  emptyText = 'No data yet.',
  height = 260,
  children,
  summary,
}: ChartFrameProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent>
        {empty ? (
          <EmptyState icon={<BarChart3 />} title={emptyText} className="py-8" />
        ) : (
          <div role="img" aria-label={`${title}. ${summary}`} style={{ width: '100%', height }}>
            <ResponsiveContainer width="100%" height="100%">
              {children}
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export interface BarDatum {
  label: string;
  value: number;
}

export function BarChartCard({
  title,
  description,
  data,
  valueLabel = 'Results',
  emptyText,
}: {
  title: string;
  description?: string;
  data: BarDatum[];
  valueLabel?: string;
  emptyText?: string;
}) {
  const empty = data.every((d) => d.value === 0);
  const summary = data.map((d) => `${d.label}: ${d.value}`).join(', ');
  return (
    <ChartFrame
      title={title}
      description={description}
      empty={empty}
      emptyText={emptyText}
      summary={summary}
    >
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey="label" tick={axisStyle} tickLine={false} axisLine={false} />
        <YAxis tick={axisStyle} tickLine={false} axisLine={false} allowDecimals={false} />
        <Tooltip
          cursor={{ fill: 'var(--muted)' }}
          contentStyle={tooltipStyle}
          formatter={(v) => [String(v), valueLabel]}
        />
        <Bar dataKey="value" name={valueLabel} radius={[6, 6, 0, 0]} fill="var(--chart-1)" />
      </BarChart>
    </ChartFrame>
  );
}

export interface LineSeries {
  key: string;
  label: string;
  color?: string;
}

export function LineChartCard({
  title,
  description,
  data,
  xKey,
  series,
  yDomain,
  emptyText,
  valueSuffix = '',
}: {
  title: string;
  description?: string;
  data: Record<string, string | number | null>[];
  xKey: string;
  series: LineSeries[];
  yDomain?: [number, number];
  emptyText?: string;
  valueSuffix?: string;
}) {
  const empty = data.length === 0;
  const summary = `${data.length} data points across ${series.map((s) => s.label).join(', ')}`;
  return (
    <ChartFrame
      title={title}
      description={description}
      empty={empty}
      emptyText={emptyText}
      summary={summary}
    >
      <LineChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: -12 }}>
        <CartesianGrid vertical={false} stroke="var(--border)" />
        <XAxis dataKey={xKey} tick={axisStyle} tickLine={false} axisLine={false} />
        <YAxis
          tick={axisStyle}
          tickLine={false}
          axisLine={false}
          domain={yDomain ?? ['auto', 'auto']}
        />
        <Tooltip contentStyle={tooltipStyle} formatter={(v) => [`${v}${valueSuffix}`]} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        {series.map((s, i) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={s.color ?? CHART_COLORS[i % CHART_COLORS.length]}
            strokeWidth={2}
            dot={{ r: 3 }}
            connectNulls
          />
        ))}
      </LineChart>
    </ChartFrame>
  );
}

export interface DonutDatum {
  label: string;
  value: number;
}

export function DonutChartCard({
  title,
  description,
  data,
  emptyText,
}: {
  title: string;
  description?: string;
  data: DonutDatum[];
  emptyText?: string;
}) {
  const total = data.reduce((s, d) => s + d.value, 0);
  const summary = data.map((d) => `${d.label} ${d.value}`).join(', ');
  return (
    <ChartFrame
      title={title}
      description={description}
      empty={total === 0}
      emptyText={emptyText}
      summary={summary}
    >
      <PieChart>
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Pie
          data={data}
          dataKey="value"
          nameKey="label"
          innerRadius="55%"
          outerRadius="80%"
          paddingAngle={2}
          stroke="none"
        >
          {data.map((d, i) => (
            <Cell key={d.label} fill={CHART_COLORS[i % CHART_COLORS.length]} />
          ))}
        </Pie>
      </PieChart>
    </ChartFrame>
  );
}

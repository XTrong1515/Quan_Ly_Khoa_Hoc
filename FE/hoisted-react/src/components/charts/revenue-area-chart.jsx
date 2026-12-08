import { useTheme } from '@/store/theme';
import {
  ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ReferenceLine,
} from 'recharts';
import { formatVND } from '@/lib/format';

/** Biểu đồ doanh thu theo ngày — dùng chung cho dashboard admin và trang doanh thu giảng viên. */
export function useChartColors() {
  const mode = useTheme((s) => s.mode);
  return mode === 'dark'
    ? {
        accent:    '#6EA8FE',
        grid:      'rgba(255,255,255,0.07)',
        tick:      '#9498A3',
        tickFaint: '#6B6F7A',
        bg:        '#16171B',
        bg2:       '#202227',
        ink:       '#ECEDF0',
        ink2:      '#BCBFC7',
        edge:      '#2E3138',
        shadow:    '#000000',
      }
    : {
        accent:    '#1D4ED8',
        grid:      'rgba(24,24,27,0.07)',
        tick:      '#55555D',
        tickFaint: '#66666E',
        bg:        '#FFFFFF',
        bg2:       '#F4F4F2',
        ink:       '#18181B',
        ink2:      '#3F3F46',
        edge:      '#E2E2DE',
        shadow:    '#18181B',
      };
}

// 1.2M / 9K — trục Y và nhãn trung bình (trước đây nhãn luôn tính theo M → "TB 0.0M" khi doanh thu nhỏ)
const compactVND = (v) => (v >= 1_000_000 ? `${(v / 1_000_000).toFixed(v < 10_000_000 ? 1 : 0)}M` : `${(v / 1_000).toFixed(0)}K`);

/** data: [{ date: 'YYYY-MM-DD', revenue }] */
export function RevenueAreaChart({ data, chart, range, label = 'Doanh thu' }) {
  // id phải là một từ liền (không dấu cách) — nếu không url(#id) hỏng và vùng tô rơi về màu đen mặc định
  const id = `revGrad-${label.replace(/\W/g, '')}`;
  const nonZeroDays = data.filter((d) => d.revenue > 0);
  const avg = nonZeroDays.length
    ? data.reduce((s, d) => s + d.revenue, 0) / data.length
    : 0;
  // With sparse data the line hugs zero — mark the actual sale days with dots
  const showDots = nonZeroDays.length > 0 && nonZeroDays.length <= 15;
  const tickInterval = Math.max(0, Math.ceil(data.length / 8) - 1);
  const yMax = Math.max(...data.map((d) => d.revenue), 0);

  const fmtDate = (d) => {
    if (!d) return '';
    const [y, m, day] = d.split('-');
    return range >= 365 ? `${m}/${y.slice(2)}` : `${day}/${m}`;
  };

  if (yMax === 0) {
    return (
      <div className="h-[220px] grid place-items-center">
        <p className="text-[12px] text-ink-3">Chưa có doanh thu trong khoảng thời gian này</p>
      </div>
    );
  }

  return (
    <ResponsiveContainer width="100%" height={220}>
      <AreaChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 4 }}>
        <defs>
          {/* Nền vùng phẳng (không gradient) + lưới chấm nhạt */}
          <pattern id={id} width="6" height="6" patternUnits="userSpaceOnUse">
            <rect width="6" height="6" fill={chart.accent} fillOpacity={0.12} />
            <rect width="2" height="2" fill={chart.accent} fillOpacity={0.45} />
          </pattern>
        </defs>

        <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} vertical={false} />

        <XAxis
          dataKey="date"
          tick={{ fontSize: 10, fill: chart.tick }}
          tickFormatter={fmtDate}
          axisLine={false} tickLine={false}
          interval={tickInterval}
        />
        <YAxis
          tick={{ fontSize: 10, fill: chart.tickFaint }}
          tickFormatter={compactVND}
          axisLine={false} tickLine={false}
          width={44}
          domain={[0, 'auto']}
        />

        <Tooltip
          cursor={{ stroke: chart.tick, strokeWidth: 1, strokeDasharray: '4 2' }}
          contentStyle={{
            background: chart.bg,
            border: `1px solid ${chart.edge}`,
            borderRadius: 8,
            fontSize: 12,
            fontWeight: 500,
            color: chart.ink,
            boxShadow: `0 8px 24px -8px ${chart.shadow}33`,
          }}
          itemStyle={{ color: chart.ink2 }}
          formatter={v => [formatVND(v), label]}
          labelFormatter={d => {
            if (!d) return '';
            const [y, m, day] = d.split('-');
            return `${day}/${m}/${y}`;
          }}
        />

        {avg > 0 && (
          <ReferenceLine
            y={avg}
            stroke={chart.tickFaint}
            strokeDasharray="6 4"
            label={{
              value: `TB ${compactVND(avg)}/ngày`,
              position: 'insideTopRight',
              fontSize: 10,
              fill: chart.tick,
              fontFamily: 'JetBrains Mono, monospace',
            }}
          />
        )}

        <Area
          type="linear"
          dataKey="revenue"
          stroke={chart.accent}
          strokeWidth={2}
          strokeLinejoin="round"
          fill={`url(#${id})`}
          dot={showDots ? { r: 3, fill: chart.accent, strokeWidth: 2, stroke: chart.bg } : false}
          activeDot={{ r: 5, fill: chart.accent, strokeWidth: 2, stroke: chart.bg }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

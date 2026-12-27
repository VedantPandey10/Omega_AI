import { Activity } from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { FatiguePoint } from '../types/demo';

interface ChartsProps {
  data: FatiguePoint[];
  title?: string;
}

interface ChartTooltipPayload {
  value: number;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: ChartTooltipPayload[];
  label?: string;
}

const CustomTooltip = ({ active, payload, label }: ChartTooltipProps) => {
  if (active && payload && payload.length) {
    return (
      <div className="bg-bg-deep border border-primary/30 p-3 rounded shadow-[0_0_15px_rgba(0,240,255,0.2)]">
        <p className="font-mono text-sm text-primary mb-2">{label}</p>
        <p className="font-mono text-xs text-text-main">Fatigue Index: {payload[0]?.value}%</p>
        <p className="font-mono text-xs text-text-main">Words Typed: {payload[1]?.value}</p>
      </div>
    );
  }
  return null;
};

export default function Charts({ data, title = 'Aggregate Analytics' }: ChartsProps) {
  return (
    <div className="bg-bg-panel border border-primary/20 rounded-lg p-5 h-[400px] flex flex-col backdrop-blur-sm">
      <h3 className="font-mono text-sm text-primary uppercase tracking-widest mb-4 flex items-center gap-2">
        <Activity size={16} /> {title}
      </h3>

      <div className="flex-1 w-full h-full">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 5, right: 20, left: -20, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(0, 240, 255, 0.1)" vertical={false} />
            <XAxis
              dataKey="time"
              stroke="#7090a0"
              tick={{ fill: '#7090a0', fontSize: 12, fontFamily: 'monospace' }}
              tickLine={false}
              axisLine={false}
            />
            <YAxis
              stroke="#7090a0"
              tick={{ fill: '#7090a0', fontSize: 12, fontFamily: 'monospace' }}
              tickLine={false}
              axisLine={false}
            />
            <Tooltip content={<CustomTooltip />} />
            <Line
              type="monotone"
              dataKey="fatigue"
              stroke="#ff4b4b"
              strokeWidth={2}
              dot={{ fill: '#ff4b4b', strokeWidth: 0, r: 4 }}
              activeDot={{ r: 6, fill: '#ff4b4b', strokeWidth: 0 }}
            />
            <Line
              type="monotone"
              dataKey="words"
              stroke="#00f0ff"
              strokeWidth={2}
              dot={{ fill: '#00f0ff', strokeWidth: 0, r: 4 }}
              activeDot={{ r: 6, fill: '#00f0ff', strokeWidth: 0 }}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>

      <div className="flex gap-6 mt-4 justify-center">
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-[#ff4b4b]"></div>
          <span className="font-mono text-xs text-text-dim">Fatigue Index</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="w-3 h-3 rounded-full bg-primary"></div>
          <span className="font-mono text-xs text-text-dim">Words Typed</span>
        </div>
      </div>
    </div>
  );
}

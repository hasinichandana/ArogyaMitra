import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatShortDate } from '../../utils/formatters';

export function WeightTrendChart({ weightHistory = [], targetWeight }) {
  const data = weightHistory.map((item) => ({
    date: formatShortDate(item.logged_at),
    weight: Number(item.weight_kg),
    target: targetWeight ? Number(targetWeight) : undefined,
  }));

  if (data.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
        No weight logs yet. Add your weight to visualize progress.
      </div>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
          <YAxis
            domain={['dataMin - 2', 'dataMax + 2']}
            tick={{ fontSize: 12, fill: '#64748b' }}
          />
          <Tooltip
            contentStyle={{
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              fontSize: '12px',
            }}
          />
          <Line
            type="monotone"
            dataKey="weight"
            name="Weight (kg)"
            stroke="#059669"
            strokeWidth={2.5}
            dot={{ r: 4, fill: '#059669' }}
          />
          {targetWeight && (
            <Line
              type="monotone"
              dataKey="target"
              name="Target (kg)"
              stroke="#0f172a"
              strokeDasharray="5 5"
              dot={false}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function WorkoutActivityChart({ workoutHistory = [] }) {
  // Group last 4 weeks of completed workout minutes
  const buckets = {};
  for (const log of workoutHistory) {
    if (!log.completed) continue;
    const d = new Date(log.scheduled_date);
    if (Number.isNaN(d.getTime())) continue;
    const label = d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
    buckets[label] = (buckets[label] || 0) + Number(log.duration_minutes || 0);
  }

  const data = Object.entries(buckets)
    .slice(-10)
    .map(([date, minutes]) => ({ date, minutes }));

  if (data.length === 0) {
    return (
      <div className="flex h-60 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50 text-sm text-slate-500">
        Complete a workout to view activity minutes here.
      </div>
    );
  }

  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
          <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
          <YAxis tick={{ fontSize: 12, fill: '#64748b' }} />
          <Tooltip
            contentStyle={{
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              fontSize: '12px',
            }}
            formatter={(val) => [`${val} min`, 'Active Time']}
          />
          <Bar dataKey="minutes" fill="#10b981" radius={[8, 8, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

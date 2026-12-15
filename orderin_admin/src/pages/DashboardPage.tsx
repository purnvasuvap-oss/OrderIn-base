import { useMemo, useState } from 'react';
import { useAppStore } from '../store';
import { paymentMethodLabel, selectSales, type ChannelFilter } from '../store/selectors';
import { ChannelChips } from '../components/ChannelChips';
import { formatCompactINR } from '../lib/money';
import { topRestaurantsByVolume } from '../lib/topRestaurants';
import { StatCard } from '../components/StatCard';
import { BarChart, Bar, LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import { TrendingUp, Users, DollarSign, Receipt, Zap } from 'lucide-react';
import { AppLayout } from '../layouts/AppLayout';
import { format } from 'date-fns';

// Custom Tooltip Component with white text - defined outside component
const CustomPieTooltip = (props: Record<string, unknown>) => {
  const active = props.active as boolean | undefined;
  const payload = props.payload as Array<{ name?: string; value?: number }> | undefined;
  
  if (active && payload && payload.length) {
    return (
      <div style={{
        backgroundColor: 'rgba(15, 23, 42, 0.95)',
        border: '1px solid rgba(6, 182, 212, 0.5)',
        borderRadius: '0.75rem',
        padding: '8px 12px',
        color: '#f1f5f9',
      }}>
        <p style={{ margin: 0, color: '#f1f5f9', fontSize: '0.875rem' }}>
          {payload[0].name}: <span style={{ fontWeight: 'bold', color: '#f1f5f9' }}>₹{payload[0].value}</span>
        </p>
      </div>
    );
  }
  return null;
};

export const DashboardPage = () => {
  const { restaurants, transactions, selectedDateRange, isLoadingTransactions, hasLoadedRestaurants, hasLoadedTransactions } = useAppStore();
  // Numbers only once the first load is in (they used to flash 0 for seconds).
  const txLoading = isLoadingTransactions || !hasLoadedTransactions;
  const [channel, setChannel] = useState<ChannelFilter>('all');

  // One list for every number on this page: paid orders in the chosen
  // channel (default all: online, cash, card and POS) and date range.
  const sales = useMemo(
    () => selectSales(transactions, { channel, range: selectedDateRange }),
    [transactions, channel, selectedDateRange],
  );

  const stats = useMemo(() => {
    const totalRestaurants = restaurants.length;
    const totalTransactions = sales.length;
    const totalGrossVolume = sales.reduce((sum, t) => sum + t.grossAmount, 0);
    const totalPlatformEarnings = sales.reduce((sum, t) => sum + t.netPlatformEarnings, 0);
    const totalGstPayable = sales.reduce((sum, t) => sum + t.gst, 0);

    return {
      totalRestaurants,
      totalTransactions,
      totalGrossVolume,
      totalPlatformEarnings,
      totalGstPayable,
    };
  }, [restaurants, sales]);

  const earningsByDate = useMemo(() => {
    const data: Record<string, { day: number; earnings: number; count: number }> = {};
    sales.forEach((t) => {
      const when = new Date(t.createdAt);
      const key = format(when, 'yyyy-MM-dd');
      if (!data[key]) data[key] = { day: new Date(when.getFullYear(), when.getMonth(), when.getDate()).getTime(), earnings: 0, count: 0 };
      data[key].earnings += t.netPlatformEarnings;
      data[key].count += 1;
    });
    return Object.values(data)
      .sort((a, b) => a.day - b.day)
      .map(({ day, earnings, count }) => ({
        date: format(new Date(day), 'MMM dd'),
        earnings: Math.round(earnings),
        transactions: count,
      }));
  }, [sales]);

  const paymentMethodSplit = useMemo(() => {
    const data: Record<string, number> = {};
    sales.forEach((t) => {
      const method = paymentMethodLabel(t);
      data[method] = (data[method] || 0) + t.grossAmount;
    });
    return Object.entries(data).map(([method, amount]) => ({
      name: method,
      value: Math.round(amount),
    }));
  }, [sales]);

  // Every restaurant gets a bar (0 if it has no orders yet). Volume counts
  // online, cash and card orders, not only online payments.
  const topRestaurants = useMemo(
    () => topRestaurantsByVolume(restaurants, sales, 10),
    [restaurants, sales],
  );

  const colors = ['#06b6d4', '#a855f7', '#ec4899', '#f97316', '#10b981'];

  return (
    <AppLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
        <div style={{
          background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 50%, #ec4899 100%)',
          borderRadius: '1.5rem',
          padding: '2rem',
          color: 'white',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          animation: 'slideInUp 0.6s ease',
        }}>
          <h1 style={{ fontSize: '2.25rem', fontWeight: '900' }}>Dashboard</h1>
          <p style={{ color: 'rgba(255, 255, 255, 0.9)', marginTop: '0.5rem', fontSize: '1.125rem' }}>Global analytics and financial insights</p>
        </div>

        <ChannelChips value={channel} onChange={setChannel} />

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: '1.5rem',
        }}>
          <StatCard
            label="Total Restaurants"
            value={hasLoadedRestaurants ? stats.totalRestaurants : 'Loading…'}
            icon={<Users size={28} />}
            color="cyan"
          />
          <StatCard
            label="Total Transactions"
            value={txLoading ? 'Loading…' : stats.totalTransactions}
            icon={<Receipt size={28} />}
            color="purple"
          />
          <StatCard
            label="Gross Volume"
            value={txLoading ? 'Loading…' : formatCompactINR(stats.totalGrossVolume)}
            icon={<DollarSign size={28} />}
            color="pink"
          />
          <StatCard
            label="Platform Earnings"
            value={txLoading ? 'Loading…' : formatCompactINR(stats.totalPlatformEarnings)}
            icon={<TrendingUp size={28} />}
            color="orange"
          />
          <StatCard
            label="GST Payable"
            value={txLoading ? 'Loading…' : formatCompactINR(stats.totalGstPayable)}
            icon={<Zap size={28} />}
            color="emerald"
          />
        </div>

        <div style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(min(400px, 100%), 1fr))',
          gap: '1.5rem',
        }}>
          <div className="card" style={{ animation: 'slideInLeft 0.6s ease' }}>
            <h2 style={{ fontSize: '1.125rem', fontWeight: '700', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#06b6d4' }}>
              <TrendingUp size={20} />
              Earnings Over Time
            </h2>
            <ResponsiveContainer width="100%" height={300}>
              <LineChart data={earningsByDate}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(6, 182, 212, 0.1)" />
                <XAxis dataKey="date" stroke="#94a3b8" />
                <YAxis stroke="#94a3b8" />
                <Tooltip
                  contentStyle={{
                    background: 'rgba(15, 23, 42, 0.9)',
                    border: '1px solid rgba(6, 182, 212, 0.3)',
                    borderRadius: '0.75rem',
                    color: '#f1f5f9',
                  }}
                />
                <Legend />
                <Line type="monotone" dataKey="earnings" stroke="#06b6d4" strokeWidth={3} name="Earnings (₹)" dot={{ fill: '#06b6d4', r: 5 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>

          <div className="card" style={{ animation: 'slideInRight 0.6s ease' }}>
            <h2 style={{ fontSize: '1.125rem', fontWeight: '700', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#a855f7' }}>
              <DollarSign size={20} />
              Payment methods (₹)
            </h2>
            <ResponsiveContainer width="100%" height={300}>
              <PieChart>
                <Pie data={paymentMethodSplit} dataKey="value" nameKey="name" cx="50%" cy="50%" outerRadius={80} label={{ fill: '#f1f5f9', fontSize: 12 }}>
                  {paymentMethodSplit.map((_, idx) => (
                    <Cell key={`cell-${idx}`} fill={colors[idx % colors.length]} />
                  ))}
                </Pie>
                <Tooltip content={<CustomPieTooltip />} />
                <Legend wrapperStyle={{ color: '#f1f5f9' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card" style={{ animation: 'slideInUp 0.6s ease' }}>
          <h2 style={{ fontSize: '1.125rem', fontWeight: '700', marginBottom: '1rem', display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#ec4899' }}>
            <Receipt size={20} />
            Top 10 Restaurants by Volume
          </h2>
          <p style={{ color: '#94a3b8', fontSize: '0.875rem', marginTop: '-0.5rem', marginBottom: '1rem' }}>
            Paid orders in the chosen channel and dates. Failed, refunded and unpaid orders are left out.
          </p>
          <ResponsiveContainer width="100%" height={380}>
            <BarChart data={topRestaurants}>
              <CartesianGrid strokeDasharray="3 3" stroke="rgba(6, 182, 212, 0.1)" />
              <XAxis
                dataKey="name"
                angle={-45}
                textAnchor="end"
                height={130}
                interval={0}
                stroke="#94a3b8"
                tick={{ fontSize: 12 }}
                tickFormatter={(name: string) => (name.length > 18 ? `${name.slice(0, 17)}…` : name)}
              />
              <YAxis stroke="#94a3b8" />
              <Tooltip
                contentStyle={{
                  background: 'rgba(15, 23, 42, 0.9)',
                  border: '1px solid rgba(6, 182, 212, 0.3)',
                  borderRadius: '0.75rem',
                  color: '#f1f5f9',
                }}
              />
              <Bar dataKey="volume" fill="#06b6d4" name="Volume (₹)" radius={[8, 8, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    </AppLayout>
  );
};

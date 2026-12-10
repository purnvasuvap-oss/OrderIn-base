import { AppLayout } from '../layouts/AppLayout';
import { useAppStore } from '../store';
import { DataTable } from '../components/DataTable';
import { Badge } from '../components/Badge';
import { ChevronRight } from 'lucide-react';
import { useEffect, useMemo } from 'react';
import { settlementMonthKey } from '../lib/monthKey';
import { useNavigate } from 'react-router-dom';

export const SettlementsPage = () => {
  const { settlements, watchAllSettlements, settlementsLoadedFor } = useAppStore();
  const restaurants = useAppStore((state) => state.restaurants);
  const navigate = useNavigate();

  // Listen to every restaurant's settlement (before, only a detail page did).
  useEffect(() => {
    if (restaurants.length) watchAllSettlements();
  }, [restaurants, watchAllSettlements]);
  const loading = restaurants.length > 0 && restaurants.some((r) => !settlementsLoadedFor?.[r.id]);

  const settlementsWithTotals = useMemo(() => {
    const overdueMs = 30 * 24 * 60 * 60 * 1000;
    return settlements.map((s) => {
      // Get current month key in "Feb 2026" format
      const currentMonthKey = settlementMonthKey();
      const currentMonthData = s.settlements?.[currentMonthKey];
      
      const payments = (currentMonthData && Array.isArray(currentMonthData.paymentHistory)) ? currentMonthData.paymentHistory : [];
      const totalPaid = payments.reduce((sum: number, p) => sum + (p.amount || 0), 0);
      const due = (currentMonthData && typeof currentMonthData.totalAmountDue === 'number') ? currentMonthData.totalAmountDue : (s.defaultSettlementAmount ?? 0);
      const pending = Math.max(0, due - totalPaid);
      const cycleStartDate = (currentMonthData && typeof currentMonthData.cycleStartDate === 'number') ? currentMonthData.cycleStartDate : (s.defaultSettlementStartDate ?? 0);
      const overdueUnpaid = pending > 0 && cycleStartDate > 0 && Date.now() - cycleStartDate > overdueMs;
      
      // Look up restaurant status
      const restaurant = restaurants.find((r) => r.id === s.restaurantId);
      const restaurantStatus = restaurant?.status ?? 'Off';
      
      // Determine display status
      let displayStatus = 'Unpaid';
      if (restaurantStatus === 'Off') {
        displayStatus = overdueUnpaid ? 'Blocked' : 'Off';
      } else if (restaurantStatus === 'Inactive') {
        displayStatus = overdueUnpaid ? 'Inactive' : 'Inactive';
      } else if (pending === 0) {
        displayStatus = 'Paid';
      } else if (overdueUnpaid) {
        displayStatus = 'Overdue';
      }
      
      return {
        ...s,
        totalPaid,
        pending,
        displayStatus,
        totalAmountDue: due,
        cycleStartDate,
      };
    });
  }, [settlements, restaurants]);

  const columns = [
    {
      header: 'Restaurant',
      accessor: 'restaurantName',
      // A restaurant without Restaurant_name (and none on the settlement)
      // still gets a readable cell.
      render: (value: unknown, row: Record<string, unknown>) => {
        const name = typeof value === 'string' ? value.trim() : '';
        return name || `Unnamed restaurant (${String(row.restaurantId || '?')})`;
      },
    },
    {
      header: 'Start Month',
      accessor: 'cycleStartDate',
      render: (value: unknown) => {
        if (typeof value === 'number' && value > 0) {
          return new Date(value).toLocaleString('default', { month: 'short', year: 'numeric' });
        }
        return '—';
      },
    },
    {
      header: 'Amount Due',
      accessor: 'totalAmountDue',
      render: (value: unknown) => {
        if (typeof value === 'number') {
          return `₹${value} / month`;
        }
        return '—';
      },
    },
    {
      header: 'Total Paid',
      accessor: 'totalPaid',
      render: (value: unknown) => `₹${value}`,
    },
    {
      header: 'Pending',
      accessor: 'pending',
      render: (value: unknown) => `₹${value}`,
    },
    {
      header: 'Status',
      accessor: 'displayStatus',
      render: (value: unknown) => {
        const status = value as string;
        return (
          <Badge
            variant={
              status === 'Paid' ? 'success' : status === 'Off' ? 'default' : status === 'Blocked' || status === 'Overdue' ? 'error' : 'warning'
            }
          >
            {status}
          </Badge>
        );
      },
    },
    {
      header: '',
      accessor: 'id',
      render: () => <ChevronRight size={20} className="text-gray-400" />,
    },
  ];

  return (
    <AppLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
        <div style={{
          background: 'linear-gradient(135deg, #10b981 0%, #06b6d4 50%, #a855f7 100%)',
          borderRadius: '1.5rem',
          padding: '2rem',
          color: 'white',
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
          animation: 'slideInUp 0.6s ease',
        }}>
          <h1 style={{ fontSize: '2.25rem', fontWeight: '900' }}>Settlements</h1>
          <p style={{ color: 'rgba(255, 255, 255, 0.9)', marginTop: '0.5rem', fontSize: '1.125rem' }}>Track restaurant settlement and payouts</p>
        </div>

        <div className="card" style={{ animation: 'slideInUp 0.8s ease' }}>
          {loading && settlementsWithTotals.length === 0 ? (
            <p role="status" style={{ padding: '1rem', textAlign: 'center', color: '#94a3b8' }}>Loading settlements…</p>
          ) : (
          <DataTable
            columns={columns}
            data={settlementsWithTotals as unknown as Record<string, unknown>[]}
            onRowClick={(row) => {
              if (row && typeof row.restaurantId === 'string') {
                navigate(`/restaurants/${row.restaurantId}`);
              }
            }}
          />
          )}
        </div>
      </div>
    </AppLayout>
  );
};

import { useState, useMemo, useEffect, useCallback } from 'react';
import type { AccessRole, RestaurantAccessCredential, RestaurantStatus } from '../types';
import { useParams } from 'react-router-dom';
import { useAppStore } from '../store';
import { settlementMonthKey } from '../lib/monthKey';
import { rupees } from '../lib/rupees';
import { AppLayout } from '../layouts/AppLayout';
import { StatCard } from '../components/StatCard';
import { Badge } from '../components/Badge';
import { DataTable } from '../components/DataTable';
import { Modal } from '../components/Modal';
import { PlatformFeeCard } from '../components/PlatformFeeCard';
import { PayoutAccountCard } from '../components/PayoutAccountCard';
import { PostpaidCard } from '../components/PostpaidCard';
import { PublicDetailsCard } from '../components/PublicDetailsCard';
import { BrandingCard } from '../components/BrandingCard';
import { MenuToolsCard } from '../components/MenuToolsCard';
import { loadBankDetails, type BankDetails } from '../lib/bankDetails';
import { format } from 'date-fns';
import { selectSales, paymentMethodLabel, type ChannelFilter } from '../store/selectors';
import { ChannelChips } from '../components/ChannelChips';
import { currentMonth, getPlatformLedger } from '../lib/platformDues';
import { app } from '../config/firebase';
import { DollarSign, TrendingUp, Zap, Activity, ChevronLeft, Eye, EyeOff, Plus, KeyRound, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { Transaction, PaymentEntry } from '../types';

// Matches Orderin-Only-POS's ROLE_COLLECTIONS (src/lib/accessControl.js) —
// these four roles are username+password staff logins for the POS app
// itself, as opposed to menuAccess/FinanceAccess/InventoryAccess/StaffAccess
// below, which are bare passcodes for the client-theme apps' dashboards.
const LOGIN_ROLES: AccessRole[] = ['mainLogin', 'managerLogin', 'cashierLogin', 'kitchenLogin'];
const LOGIN_ROLE_CARDS: { role: AccessRole; title: string }[] = [
  { role: 'mainLogin', title: 'Main login account' },
  { role: 'managerLogin', title: 'POS manager login' },
  { role: 'cashierLogin', title: 'POS cashier login' },
  { role: 'kitchenLogin', title: 'POS kitchen login' },
];

export const RestaurantDetailsPage = () => {
  const { restaurantId } = useParams();
  const navigate = useNavigate();
  const {
    getRestaurantById,
    getRestaurantTransactions,
    getSettlementsByRestaurant,
    ensureMonthlySettlement,
    setDefaultSettlementAmount,
    addPaymentToSettlementById,
    createNextSettlementIfNeeded,
    setRestaurantStatus,
    loadCustomerTransactions,
    loadRestaurantAccessCredentials,
    saveRestaurantAccessCredential,
    deleteRestaurantAccessCredential,
  } = useAppStore();
  const [activeTab, setActiveTab] = useState('overview');
  const [selectedTransaction, setSelectedTransaction] = useState<Transaction | null>(null);
  const [defaultAmountInput, setDefaultAmountInput] = useState<string>('');
  const [paymentInputs, setPaymentInputs] = useState<Record<string, string>>({});
  const [daysRemaining, setDaysRemaining] = useState(30);
  const [accessCredentials, setAccessCredentials] = useState<RestaurantAccessCredential[]>([]);
  const [accessNewUsername, setAccessNewUsername] = useState<Record<string, string>>({});
  const [accessNewSecret, setAccessNewSecret] = useState<Record<string, string>>({});
  const [accessDrafts, setAccessDrafts] = useState<Record<string, string>>({});
  const [accessVisibility, setAccessVisibility] = useState<Record<string, boolean>>({});
  const [accessHistoryRole, setAccessHistoryRole] = useState<AccessRole | null>(null);
  const [mainUpdateOpen, setMainUpdateOpen] = useState<Record<string, boolean>>({});
  const [accessLoading, setAccessLoading] = useState(false);
  // Which restaurant the passcode list was last loaded for: until it is, show
  // "Loading" instead of "Not configured".
  const [accessLoadedFor, setAccessLoadedFor] = useState<string | null>(null);
  const [accessSaving, setAccessSaving] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);

  const getCurrentMonthKey = (): string => settlementMonthKey();
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [savingPaymentFor, setSavingPaymentFor] = useState<string | null>(null);
  /** Saves one payment (this month, or a past month), then clears its box; shows the error if it fails. */
  const savePayment = async (monthKey: string, inputKey: string) => {
    if (!settlement) return;
    const amount = parseFloat(paymentInputs[inputKey] || '0');
    if (Number.isNaN(amount) || amount <= 0) return;
    setPaymentError(null);
    setSavingPaymentFor(inputKey);
    const result = await addPaymentToSettlementById(settlement.restaurantId, amount, monthKey);
    setSavingPaymentFor(null);
    if (result.ok) setPaymentInputs((m) => ({ ...m, [inputKey]: '' }));
    else setPaymentError(result.error);
  };

  const restaurant = getRestaurantById(restaurantId!);
  const [bank, setBank] = useState<BankDetails | null>(null);
  useEffect(() => {
    let alive = true;
    if (restaurantId) void loadBankDetails(restaurantId).then((b) => { if (alive) setBank(b); });
    return () => { alive = false; };
  }, [restaurantId]);
  const allTransactions = getRestaurantTransactions(restaurantId!);
  
  // Paid orders in every channel (online, cash, card, POS), or one channel.
  const [channel, setChannel] = useState<ChannelFilter>('all');
  const transactions = useMemo(() => {
    const filtered = selectSales(allTransactions, { channel });
    // Sort by date (newest first)
    return filtered.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [allTransactions, channel]);

  // Platform charges owed this month: the same figure as Admin → Platform
  // charges (the dues ledger), not worked out again from orders.
  const [owedThisMonth, setOwedThisMonth] = useState<number | null | 'error'>(null);
  useEffect(() => {
    let alive = true;
    if (!restaurantId) return undefined;
    setOwedThisMonth(null);
    getPlatformLedger(app, currentMonth())
      .then((ledger) => {
        if (!alive) return;
        const row = ledger?.rows?.find((r) => r.rid === restaurantId);
        setOwedThisMonth(row ? row.balance : 0);
      })
      .catch((err) => {
        console.error('[RestaurantDetails] platform ledger failed', err);
        if (alive) setOwedThisMonth('error');
      });
    return () => { alive = false; };
  }, [restaurantId]);
  
  const settlements = getSettlementsByRestaurant(restaurantId!);
  const settlement = settlements.length > 0 ? settlements[0] : null; // Single settlement per restaurant

  const settlementPeriods = useMemo(() => {
    if (!settlement?.settlements) return [];

    const monthTimestamp = (period: string, cycleStartDate?: number) => {
      if (cycleStartDate) return cycleStartDate;
      const parsed = new Date(`01 ${period}`).getTime();
      return Number.isNaN(parsed) ? 0 : parsed;
    };

    return Object.values(settlement.settlements)
      .sort((a, b) => monthTimestamp(b.period, b.cycleStartDate) - monthTimestamp(a.period, a.cycleStartDate));
  }, [settlement?.settlements]);

  const pastSettlementPeriods = useMemo(() => {
    const currentMonthKey = getCurrentMonthKey();
    return settlementPeriods.filter((period) => period.period !== currentMonthKey);
  }, [settlementPeriods]);

  const allSettlementPayments = useMemo(() => {
    return settlementPeriods.flatMap((period) =>
      (period.paymentHistory || []).map((payment) => ({
        ...payment,
        period: period.period,
      }))
    ).sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  }, [settlementPeriods]);

  // One minute in milliseconds for testing (change to 30 * 24 * 60 * 60 * 1000 for 30 days in production)
  const SETTLEMENT_INTERVAL_MS = 60 * 1000; // 1 minute

  // Load transactions on mount (similar to LedgerPage)
  useEffect(() => {
    if (restaurantId) {
      loadCustomerTransactions().catch(() => {});
    }
  }, [restaurantId, loadCustomerTransactions]);
  // Helper: Get current month's settlement data
  const getCurrentMonthSettlement = () => {
    if (!settlement?.settlements) return null;
    return settlement.settlements[getCurrentMonthKey()] || null;
  };

  // Debug logging: show settlement object to help diagnose UI/DB mismatch
  useEffect(() => {
    if (settlement) { 
      console.log('[Debug] RestaurantDetailsPage settlement', settlement);
    }
  }, [settlement]);

  useEffect(() => {
    if (restaurantId) {
      ensureMonthlySettlement(restaurantId);
      
      // Set up interval to check every 5 minutes if a new cycle should be created
      // Only create new period after 30 days (or SETTLEMENT_INTERVAL_MS for testing) from current period start
      const interval = setInterval(() => {
        createNextSettlementIfNeeded(restaurantId);
      }, 5 * 60 * 1000); // Check every 5 minutes
      
      return () => clearInterval(interval);
    }
  }, [ensureMonthlySettlement, createNextSettlementIfNeeded, restaurantId, SETTLEMENT_INTERVAL_MS]);

  // Calculate days remaining dynamically based on current month settlement start time
  useEffect(() => {
    if (!settlement?.settlements) {
      return;
    }
    
    const currentMonthKey = new Date().toLocaleString('default', { month: 'short', year: 'numeric' });
    const currentMonthSettlement = settlement.settlements[currentMonthKey];
    
    if (!currentMonthSettlement?.cycleStartDate) {
      return;
    }
    
    const cycleStartDate = currentMonthSettlement.cycleStartDate;
    
    const calculateAndUpdate = () => {
      const now = Date.now();
      const timeSinceCycleStart = now - cycleStartDate;
      const daysSinceCycleStart = Math.floor(timeSinceCycleStart / (24 * 60 * 60 * 1000));
      const remaining = Math.max(0, 30 - daysSinceCycleStart);
      setDaysRemaining(remaining);
    };
    
    // Calculate and update every minute
    calculateAndUpdate(); // Initial calculation
    const interval = setInterval(calculateAndUpdate, 60000); // Update every minute
    
    return () => clearInterval(interval);
  }, [settlement?.settlements]);

  const refreshAccessCredentials = useCallback(async () => {
    if (!restaurantId) return;
    setAccessLoading(true);
    setAccessError(null);
    try {
      setAccessCredentials(await loadRestaurantAccessCredentials(restaurantId));
      setAccessLoadedFor(restaurantId);
    } catch (error) {
      console.error('Failed to load restaurant access credentials:', error);
      setAccessError('Unable to load passcodes. Check Firebase permissions and try again.');
    } finally {
      setAccessLoading(false);
    }
  }, [loadRestaurantAccessCredentials, restaurantId]);

  useEffect(() => {
    if (restaurantId && activeTab === 'passcodes') {
      void refreshAccessCredentials();
    }
  }, [activeTab, refreshAccessCredentials, restaurantId]);

  const accessPending = !accessError && (accessLoading || accessLoadedFor !== restaurantId);

  const saveAccessCredential = async (role: AccessRole, credential?: RestaurantAccessCredential) => {
    const draftKey = credential ? `${role}:${credential.id}` : role;
    const isLoginRole = LOGIN_ROLES.includes(role);
    const secret = credential ? accessDrafts[draftKey] || '' : isLoginRole ? accessNewSecret[role] || '' : accessDrafts[role] || '';
    const username = isLoginRole ? (credential?.username || accessNewUsername[role] || '').trim() : undefined;
    if (!secret.trim() || (isLoginRole && !username)) {
      setAccessError(isLoginRole ? 'Enter a username and password.' : 'Enter a new passcode.');
      return;
    }

    setAccessSaving(true);
    setAccessError(null);
    try {
      await saveRestaurantAccessCredential({
        restaurantId: restaurantId!,
        role,
        credentialId: credential?.id,
        username,
        secret,
      });
      if (isLoginRole) {
        setAccessNewSecret((values) => ({ ...values, [role]: '' }));
        setAccessNewUsername((values) => ({ ...values, [role]: '' }));
      }
      setAccessDrafts((drafts) => ({ ...drafts, [draftKey]: '' }));
      await refreshAccessCredentials();
    } catch (error) {
      console.error('Failed to save restaurant access credential:', error);
      setAccessError(error instanceof Error ? error.message : 'Unable to save passcode.');
    } finally {
      setAccessSaving(false);
    }
  };

  const removeAccessCredential = async (credential: RestaurantAccessCredential) => {
    setAccessSaving(true);
    setAccessError(null);
    try {
      await deleteRestaurantAccessCredential(restaurantId!, credential.role, credential.id);
      await refreshAccessCredentials();
    } catch (error) {
      console.error('Failed to delete restaurant access credential:', error);
      setAccessError('Unable to delete passcode. Please try again.');
    } finally {
      setAccessSaving(false);
    }
  };

  const handleSetDefaultAmount = () => {
    const amount = parseFloat(defaultAmountInput || '0');
    if (!isNaN(amount) && amount > 0 && restaurantId) {
      setDefaultSettlementAmount(restaurantId, amount);
      setDefaultAmountInput('');
    }
  };

  const stats = useMemo(() => {
    // Total Orders = count of transactions loaded for this restaurant
    const totalOrders = transactions.length;
    
    // Calculate aggregates based on transaction breakdowns
    const totalRevenue = transactions.reduce((sum: number, t) => sum + t.grossAmount, 0);
    const restaurantShare = transactions.reduce((sum: number, t) => sum + t.restaurantReceivable, 0);
    
    // Platform earnings = sum of all platformFee (before GST)
    const platformEarningsBeforeGst = transactions.reduce((sum: number, t) => sum + t.platformFee, 0);
    
    // Total GST collected on platform earnings
    const gstPayable = transactions.reduce((sum: number, t) => sum + t.gst, 0);
    
    // Total Razorpay fees (already included in platformFee calculation)
    const razorpayFees = transactions.reduce((sum: number, t) => sum + t.razorpayFee, 0);
    
    // Net Platform Earnings = platform fee - razorpay fee - GST
    const platformEarningsAfterFees = transactions.reduce((sum: number, t) => sum + t.netPlatformEarnings, 0);
    // Cash/card platform charges the restaurant still has to pay (see Platform charges).
    const platformFeeOwed = transactions.reduce((sum: number, t) => sum + (t.platformFeeOwed ?? 0), 0);

    return { 
      totalOrders, 
      totalRevenue, 
      platformEarningsBeforeGst,
      platformEarningsAfterFees,
      platformFeeOwed,
      gstPayable, 
      razorpayFees, 
      restaurantShare 
    };
  }, [transactions]);

  if (!restaurant) {
    return (
      <AppLayout>
        <div className="text-center py-12">
          <h2 className="text-xl font-bold text-gray-900">Restaurant not found</h2>
        </div>
      </AppLayout>
    );
  }

  const transactionColumns = [
    {
      header: 'DateTime',
      accessor: 'createdAt',
      render: (value: unknown) => format(new Date(value as Date), 'dd MMM HH:mm'),
    },
    { header: 'Order ID', accessor: 'orderId' },
    {
      header: 'Method',
      accessor: 'id',
      render: (_value: unknown, row: unknown): React.ReactNode => {
        // Cash, Card, POS · Cash, Online · UPI…: Cash/Card/POS orders have no
        // OnlinePayMethod and showed "N/A" (PR #9 rectification, item 8a).
        return paymentMethodLabel(row as Transaction);
      },
    },
    {
      header: 'Gross Amount',
      accessor: 'grossAmount',
      render: (value: unknown) => `₹${rupees(value)}`,
    },
    {
      header: 'Platform Fee',
      accessor: 'platformFee',
      render: (value: unknown) => `₹${rupees(value)}`,
    },
    {
      header: 'Status',
      accessor: 'status',
      render: (value: unknown) => (
        <Badge variant={value === 'Paid' ? 'success' : value === 'Failed' ? 'error' : 'warning'}>
          {value as React.ReactNode}
        </Badge>
      ),
    },
    {
      header: '',
      accessor: 'id',
      render: () => <Eye size={18} className="text-blue-600 cursor-pointer" />,
    },
  ];

  return (
    <AppLayout>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '2rem' }}>
        <button
          onClick={() => navigate('/restaurants')}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            color: '#06b6d4',
            background: 'none',
            border: 'none',
            fontWeight: '500',
            cursor: 'pointer',
            transition: 'color 0.2s ease',
          }}
          onMouseEnter={(e) => {
            (e.currentTarget as HTMLElement).style.color = '#0891b2';
          }}
          onMouseLeave={(e) => {
            (e.currentTarget as HTMLElement).style.color = '#06b6d4';
          }}
        >
          <ChevronLeft size={20} />
          Back to Restaurants
        </button>

        <div
          style={{
            background: 'linear-gradient(135deg, #06b6d4 0%, #a855f7 50%, #ec4899 100%)',
            borderRadius: '1.5rem',
            padding: '2rem',
            color: 'white',
            boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2)',
            animation: 'slideInUp 0.6s ease',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <h1 style={{ fontSize: '2.25rem', fontWeight: '900' }}>{restaurant.Restaurant_name}</h1>
              <p style={{ color: 'rgba(255, 255, 255, 0.9)', marginTop: '0.5rem', fontSize: '1.125rem' }}>
                Code: {restaurant.code}
              </p>
            </div>
            <div
              style={{
                background: 'rgba(255, 255, 255, 0.2)',
                border: '1px solid rgba(255, 255, 255, 0.3)',
                borderRadius: '9999px',
                paddingLeft: '0.75rem',
                paddingRight: '0.75rem',
                paddingTop: '0.375rem',
                paddingBottom: '0.375rem',
                fontSize: '0.75rem',
                fontWeight: '500',
                color: 'white',
              }}
            >
              {restaurant.status}
            </div>
          </div>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
            gap: '1.5rem',
          }}
        >
          <StatCard label="Total Orders" value={stats.totalOrders} icon={<Activity size={24} />} color="cyan" />
          <StatCard
            label="Gross Revenue"
            value={`₹${rupees(stats.totalRevenue)}`}
            icon={<DollarSign size={24} />}
            color="purple"
          />
          <StatCard
            label="Restaurant Share"
            value={`₹${rupees(stats.restaurantShare)}`}
            icon={<TrendingUp size={24} />}
            color="emerald"
          />
          <StatCard
            label="Platform earnings (online, received)"
            value={`₹${rupees(stats.platformEarningsAfterFees)}`}
            icon={<DollarSign size={24} />}
            color="pink"
          />
          <StatCard
            label="Platform charges owed this month (cash/card/POS)"
            value={owedThisMonth === null ? 'Loading…' : owedThisMonth === 'error' ? '—' : `₹${rupees(owedThisMonth)}`}
            icon={<DollarSign size={24} />}
            color="orange"
          />
          <StatCard
            label="Razorpay Fees"
            value={`₹${rupees(stats.razorpayFees)}`}
            icon={<Zap size={24} />}
            color="orange"
          />
          <StatCard
            label="Tax on platform fee"
            value={`₹${rupees(stats.gstPayable)}`}
            icon={<TrendingUp size={24} />}
            color="cyan"
          />
        </div>

        <div className="card">
          <div className="restaurant-tabs" style={{ display: 'flex', flexWrap: 'wrap', borderBottom: '1px solid rgba(6, 182, 212, 0.2)', background: 'rgba(30, 27, 75, 0.5)' }}>
            {['overview', 'transactions', 'settlement', 'settings', 'passcodes'].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveTab(tab)}
                style={{
                  paddingLeft: '2rem',
                  paddingRight: '2rem',
                  paddingTop: '1.25rem',
                  paddingBottom: '1.25rem',
                  fontWeight: '600',
                  fontSize: '0.875rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.05em',
                  transition: 'all 0.2s ease',
                  border: 'none',
                  background: 'none',
                  cursor: 'pointer',
                  color: activeTab === tab ? '#06b6d4' : '#94a3b8',
                  position: 'relative',
                  borderBottom: activeTab === tab ? '2px solid #06b6d4' : 'none',
                }}
              >
                {tab.charAt(0).toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          <div style={{ padding: '1.5rem' }}>
            {activeTab === 'overview' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div>
                  <p className="text-sm text-gray-600">Code</p>
                  <p className="text-lg font-semibold text-gray-900">{restaurant.code}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Owner</p>
                  <p className="text-lg font-semibold text-gray-900">{restaurant.Owner}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Owner Contact</p>
                  <p className="text-lg font-semibold text-gray-900">{restaurant.Owner_Contact}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Email</p>
                  <p className="text-lg font-semibold text-gray-900">{restaurant.email}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Address</p>
                  <p className="text-lg font-semibold text-gray-900">{restaurant.address}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Bank Account</p>
                  <p className="text-lg font-semibold text-gray-900">{bank?.account || restaurant.account}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">IFSC</p>
                  <p className="text-lg font-semibold text-gray-900">{bank?.IFSC || restaurant.IFSC}</p>
                </div>
              </div>
            )}

            {activeTab === 'passcodes' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '0.35rem' }}>
                    <KeyRound size={20} color="#06b6d4" />
                    <h2 style={{ color: '#f1f5f9', fontSize: '1.1rem', fontWeight: 800 }}>Login passcodes</h2>
                  </div>
                  <p style={{ color: '#94a3b8', fontSize: '0.875rem' }}>
                    Manage the POS staff logins (used by Orderin-Only-POS) and the client theme&apos;s passcodes. Values are shown only when you choose to reveal them.
                  </p>
                </div>

                {accessPending && <p role="status" style={{ color: '#94a3b8', fontSize: '0.875rem' }}>Loading credentials...</p>}

                {accessError && (
                  <div role="alert" style={{ padding: '0.75rem', borderRadius: '0.5rem', color: '#fecaca', background: 'rgba(127,29,29,0.35)', border: '1px solid rgba(248,113,113,0.35)' }}>
                    {accessError}
                  </div>
                )}

                {LOGIN_ROLE_CARDS.map(({ role, title }) => (
                  <div key={role} style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.55)', border: '1px solid rgba(6,182,212,0.15)' }}>
                    <p style={{ color: '#f1f5f9', fontWeight: 700, marginBottom: '0.75rem' }}>{title}</p>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.75rem', alignItems: 'end' }}>
                      <label style={{ color: '#94a3b8', fontSize: '0.8rem' }}>
                        Username
                        <input
                          value={accessNewUsername[role] || ''}
                          onChange={(event) => setAccessNewUsername((values) => ({ ...values, [role]: event.target.value }))}
                          placeholder="e.g. admin"
                          style={{ display: 'block', width: '100%', marginTop: '0.35rem', padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }}
                        />
                      </label>
                      <label style={{ color: '#94a3b8', fontSize: '0.8rem' }}>
                        New password
                        <input
                          type="password"
                          value={accessNewSecret[role] || ''}
                          onChange={(event) => setAccessNewSecret((values) => ({ ...values, [role]: event.target.value }))}
                          placeholder="Password"
                          style={{ display: 'block', width: '100%', marginTop: '0.35rem', padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }}
                        />
                      </label>
                    </div>
                    <div style={{ marginTop: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {accessCredentials.filter((credential) => credential.role === role).map((credential) => (
                        <div key={credential.id} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: '0.5rem', alignItems: 'center', padding: '0.6rem 0.75rem', borderRadius: '0.5rem', background: 'rgba(30,41,59,0.65)' }}>
                          <span style={{ color: '#cbd5e1', fontFamily: 'monospace' }}>{credential.username}</span>
                          {credential.secret ? (
                          <div style={{ display: 'flex', gap: '0.35rem' }}>
                            <input
                              aria-label={`Current password for ${credential.username}`}
                              type={accessVisibility[`current:${credential.id}`] ? 'text' : 'password'}
                              value={credential.secret}
                              readOnly
                              style={{ minWidth: 0, flex: 1, padding: '0.5rem', borderRadius: '0.4rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }}
                            />
                            <button type="button" aria-label={`Show current password for ${credential.username}`} onClick={() => setAccessVisibility((values) => ({ ...values, [`current:${credential.id}`]: !values[`current:${credential.id}`] }))} style={{ border: 'none', background: 'none', color: '#94a3b8' }}>
                              {accessVisibility[`current:${credential.id}`] ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                          ) : (
                            <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>Password set (hidden)</span>
                          )}
                          <div style={{ display: 'flex', gap: '0.25rem' }}>
                            <button type="button" disabled={accessSaving} onClick={() => setMainUpdateOpen((values) => ({ ...values, [credential.id]: !values[credential.id] }))} style={{ padding: '0.5rem 0.7rem', borderRadius: '0.4rem', border: 'none', background: '#0891b2', color: 'white', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>Update</button>
                            <button type="button" aria-label={`Delete ${credential.username} login`} disabled={accessSaving} onClick={() => void removeAccessCredential(credential)} style={{ border: 'none', background: 'none', color: '#f87171' }}>
                              <Trash2 size={16} />
                            </button>
                          </div>
                          {mainUpdateOpen[credential.id] && (
                            <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                              <input
                                aria-label={`New password for ${credential.username}`}
                                type={accessVisibility[`new:${credential.id}`] ? 'text' : 'password'}
                                value={accessDrafts[`${role}:${credential.id}`] || ''}
                                onChange={(event) => setAccessDrafts((values) => ({ ...values, [`${role}:${credential.id}`]: event.target.value }))}
                                placeholder="New password"
                                style={{ minWidth: 0, flex: 1, padding: '0.5rem', borderRadius: '0.4rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }}
                              />
                              <button type="button" aria-label={`Show new password for ${credential.username}`} onClick={() => setAccessVisibility((values) => ({ ...values, [`new:${credential.id}`]: !values[`new:${credential.id}`] }))} style={{ border: 'none', background: 'none', color: '#94a3b8', cursor: 'pointer' }}>
                                {accessVisibility[`new:${credential.id}`] ? <EyeOff size={16} /> : <Eye size={16} />}
                              </button>
                              <button type="button" disabled={accessSaving} onClick={() => void saveAccessCredential(role, credential)} style={{ padding: '0.5rem 0.7rem', borderRadius: '0.4rem', border: 'none', background: '#0891b2', color: 'white', fontWeight: 700, cursor: 'pointer' }}>Save password</button>
                            </div>
                          )}
                        </div>
                      ))}
                      <button type="button" disabled={accessSaving} onClick={() => void saveAccessCredential(role)} style={{ alignSelf: 'flex-start', padding: '0.6rem 1rem', borderRadius: '0.5rem', border: 'none', background: 'linear-gradient(135deg,#06b6d4,#6366f1)', color: 'white', fontWeight: 700 }}>
                        Add account
                      </button>
                    </div>
                  </div>
                ))}

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(250px, 1fr))', gap: '1rem' }}>
                  {([
                    ['menuAccess', 'Menu login'],
                    ['FinanceAccess', 'Finance login'],
                    ['InventoryAccess', 'Inventory login'],
                    ['StaffAccess', 'Staff login'],
                  ] as const).map(([role, label]) => {
                    const credentials = accessCredentials.filter((credential) => credential.role === role);
                    return (
                      <div key={role} style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.55)', border: '1px solid rgba(168,85,247,0.15)' }}>
                        <p style={{ color: '#f1f5f9', fontWeight: 700 }}>{label}</p>
                        <p style={{ color: accessPending ? '#94a3b8' : credentials.length > 0 ? '#34d399' : '#fbbf24', fontSize: '0.75rem', margin: '0.35rem 0 0.75rem' }}>
                          {accessPending
                            ? 'Loading…'
                            : credentials.length > 0 ? `${credentials.length} passcode${credentials.length === 1 ? '' : 's'} configured` : 'Not configured'}
                        </p>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', alignItems: 'stretch' }}>
                          <div style={{ display: 'flex', gap: '0.35rem', flex: 1, width: '100%' }}>
                            <input aria-label={`New ${label} passcode to add`} type={accessVisibility[`new:${role}`] ? 'text' : 'password'} value={accessDrafts[role] || ''} onChange={(event) => setAccessDrafts((values) => ({ ...values, [role]: event.target.value }))} placeholder="New passcode to add" style={{ minWidth: 0, flex: 1, padding: '0.5rem', borderRadius: '0.4rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }} />
                            <button type="button" aria-label={`Show new ${label} passcode to add`} onClick={() => setAccessVisibility((values) => ({ ...values, [`new:${role}`]: !values[`new:${role}`] }))} style={{ border: 'none', background: 'none', color: '#94a3b8' }}>{accessVisibility[`new:${role}`] ? <EyeOff size={15} /> : <Eye size={15} />}</button>
                          </div>
                          <button type="button" disabled={accessSaving} onClick={() => void saveAccessCredential(role)} style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '0.4rem', border: 'none', background: '#7c3aed', color: 'white', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>Add passcode</button>
                          <button type="button" onClick={() => setAccessHistoryRole(role)} style={{ width: '100%', padding: '0.5rem 0.75rem', borderRadius: '0.4rem', border: '1px solid rgba(168,85,247,0.5)', background: 'rgba(124,58,237,0.15)', color: '#c4b5fd', fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' }}>
                            View old passcodes ({credentials.length})
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'transactions' && (
              <>
              <div style={{ marginBottom: '0.75rem' }}><ChannelChips value={channel} onChange={setChannel} /></div>
              <DataTable
                columns={transactionColumns}
                data={transactions as unknown as Record<string, unknown>[]}
                onRowClick={(row) => setSelectedTransaction(row as unknown as Transaction)}
              />
              </>
            )}

            {activeTab === 'settlement' && settlement ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
                {/* Default Amount Due Setting */}
                <div style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(99,102,241,0.1)', border: '1px solid rgba(99,102,241,0.3)' }}>
                  <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.5rem' }}>Default Monthly Amount Due</p>
                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <input
                      type="number"
                      placeholder="Set default amount for all new settlements"
                      value={defaultAmountInput}
                      onChange={(e) => setDefaultAmountInput(e.target.value)}
                      style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(99,102,241,0.2)', background: 'transparent', color: '#f1f5f9' }}
                    />
                    <button onClick={handleSetDefaultAmount} style={{ padding: '0.6rem 1rem', borderRadius: '0.5rem', background: 'linear-gradient(135deg,#6366f1,#8b5cf6)', color: 'white', fontWeight: 700 }}>Set</button>
                  </div>
                  {settlement.defaultSettlementAmount > 0 && (
                    <p style={{ fontSize: '0.875rem', color: '#10b981', marginTop: '0.5rem' }}>Current default: ₹{rupees(settlement.defaultSettlementAmount)}</p>
                  )}
                </div>

                {/* Additional Amount - Global Overpayment Section */}
                {(() => {
                  const globalOverpayment = settlement?.currentOverpayment ?? 0;
                  
                  return (
                    <div style={{ padding: '1rem', borderRadius: '0.75rem', background: globalOverpayment > 0 ? 'rgba(251,146,60,0.1)' : 'rgba(56,189,248,0.05)', border: globalOverpayment > 0 ? '1px solid rgba(251,146,60,0.3)' : '1px solid rgba(56,189,248,0.2)' }}>
                      <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.75rem' }}>Additional Amount</p>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                        <div>
                          <p style={{ fontSize: '0.875rem', color: '#f1f5f9' }}>Available from Previous Overpayments</p>
                          <p style={{ fontSize: '0.75rem', color: '#cbd5e1', marginTop: '0.25rem' }}>This will be automatically deducted from next month</p>
                        </div>
                        <div style={{ textAlign: 'right' }}>
                          <p style={{ fontSize: '1.75rem', fontWeight: 900, color: globalOverpayment > 0 ? '#f59e0b' : '#94a3b8' }}>₹{rupees(globalOverpayment)}</p>
                          <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.25rem' }}>Present</p>
                        </div>
                      </div>
                    </div>
                  );
                })()}

                {settlement && getCurrentMonthSettlement() ? (
                <div style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)' }}>
                  {(() => {
                    const currentMonthData = getCurrentMonthSettlement();
                    if (!currentMonthData) return null;

                    return (
                      <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <p style={{ fontSize: '0.875rem', color: '#94a3b8' }}>Current Period</p>
                        {currentMonthData.totalAmountDue > 0 && currentMonthData.totalPaid >= currentMonthData.totalAmountDue && (
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.25rem', padding: '0.25rem 0.5rem', borderRadius: '0.375rem', background: 'rgba(34,197,94,0.2)', border: '1px solid rgba(34,197,94,0.4)' }}>
                            <span style={{ fontSize: '0.75rem', fontWeight: 700, color: '#22c55e' }}>✓ Completed</span>
                            {currentMonthData.settledDate && (
                              <span style={{ fontSize: '0.65rem', color: '#10b981', marginLeft: '0.25rem' }}>
                                {new Date(currentMonthData.settledDate).toLocaleDateString('en-IN', { month: 'short', day: 'numeric', year: 'numeric' })}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <p style={{ fontSize: '1rem', fontWeight: 700, color: '#f1f5f9' }}>{currentMonthData.period}</p>
                      {!(currentMonthData.totalAmountDue > 0 && currentMonthData.totalPaid >= currentMonthData.totalAmountDue) && (
                        <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.25rem' }}>Days Remaining: {daysRemaining}</p>
                      )}
                    </div>
                    <div style={{ display: 'flex', gap: '1rem', alignItems: 'center' }}>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Default Amount</p>
                        <p style={{ fontSize: '1rem', fontWeight: 800, color: '#f1f5f9' }}>₹{rupees(currentMonthData.defaultAmountForMonth || currentMonthData.totalAmountDue)}</p>
                      </div>
                      {(currentMonthData.carryOverCredit ?? 0) > 0 && (
                        <div style={{ textAlign: 'right' }}>
                          <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Carryover Credit</p>
                          <p style={{ fontSize: '1rem', fontWeight: 800, color: '#8b5cf6' }}>-₹{rupees(currentMonthData.carryOverCredit ?? 0)}</p>
                        </div>
                      )}
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Total Due</p>
                        <p style={{ fontSize: '1rem', fontWeight: 800, color: '#f1f5f9' }}>₹{rupees(currentMonthData.totalAmountDue)}</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Total Paid</p>
                        <p style={{ fontSize: '1rem', fontWeight: 800, color: '#10b981' }}>₹{rupees(currentMonthData.totalPaid)}</p>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Pending</p>
                        <p style={{ fontSize: '1rem', fontWeight: 800, color: '#ef4444' }}>₹{rupees(Math.max(0, currentMonthData.totalAmountDue - currentMonthData.totalPaid))}</p>
                      </div>
                      {(currentMonthData.overpaymentAmount ?? 0) > 0 && (
                        <div style={{ textAlign: 'right' }}>
                          <p style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Overpayment</p>
                          <p style={{ fontSize: '1rem', fontWeight: 800, color: '#f59e0b' }}>₹{rupees(currentMonthData.overpaymentAmount ?? 0)}</p>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Carryover Credit Breakdown */}
                  {(currentMonthData.carryOverCredit ?? 0) > 0 && (
                    <div style={{ padding: '0.75rem', borderRadius: '0.5rem', background: 'rgba(139,92,246,0.1)', border: '1px solid rgba(139,92,246,0.3)', marginBottom: '0.75rem' }}>
                      <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '0.5rem' }}>Amount Calculation Breakdown</p>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.875rem', color: '#cbd5e1' }}>
                        <div>
                          <div>Default Amount: <span style={{ fontWeight: 700, color: '#f1f5f9' }}>₹{rupees(currentMonthData.defaultAmountForMonth || currentMonthData.totalAmountDue)}</span></div>
                          <div style={{ marginTop: '0.25rem' }}>Carryover Credit: <span style={{ fontWeight: 700, color: '#8b5cf6' }}>-₹{rupees(currentMonthData.carryOverCredit ?? 0)}</span></div>
                        </div>
                        <div style={{ textAlign: 'right', borderTop: '1px solid rgba(139,92,246,0.3)', paddingTop: '0.5rem' }}>
                          <div>Amount Due This Month: <span style={{ fontWeight: 700, color: '#f1f5f9' }}>₹{rupees(currentMonthData.totalAmountDue)}</span></div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Period Status and Closure Message */}
                  {(() => {
                    const dueAmount = currentMonthData.totalAmountDue;
                    const totalPaid = currentMonthData.totalPaid;
                    // Closed only when an amount is set and paid. Due ₹0 means no amount yet.
                    const isClosed = dueAmount > 0 && totalPaid >= dueAmount;
                    if (!(dueAmount > 0)) {
                      return (
                        <div style={{ marginBottom: '0.75rem', padding: '0.75rem', borderRadius: '0.5rem', background: 'rgba(245,158,11,0.1)', border: '1px solid rgba(245,158,11,0.3)', color: '#fbbf24', fontWeight: 600 }}>
                          No amount set for this month yet. Set a default amount in Settings.
                        </div>
                      );
                    }

                    if (isClosed) {
                      let closureReason = 'Period closed — Paid in full';
                      if (totalPaid > dueAmount) {
                        const overpaid = totalPaid - dueAmount;
                        closureReason = `Period closed — Overpaid by ₹${rupees(overpaid)}`;
                      }
                      return (
                        <div style={{ marginBottom: '0.75rem', padding: '0.75rem', borderRadius: '0.5rem', background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)', color: '#94a3b8', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          <div style={{ fontWeight: 700, color: '#10b981' }}>✓ {closureReason}</div>
                          <div style={{ fontSize: '0.875rem' }}>No further payments can be added for this period.</div>
                        </div>
                      );
                    }
                    return null;
                  })()}

                  {/* Payment Input - Only show if period is NOT fully paid */}
                  {(() => {
                    const dueAmount = currentMonthData.totalAmountDue;
                    const totalPaid = currentMonthData.totalPaid;
                    const remaining = Math.max(0, dueAmount - totalPaid);
                    const isClosed = !(dueAmount > 0) || totalPaid >= dueAmount;
                    
                    // If period is closed, don't show this section at all
                    if (isClosed) {
                      return null;
                    }

                    return (
                      <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '0.75rem', alignItems: 'center' }}>
                        <input
                          type="number"
                          placeholder={`Add payment (₹${rupees(remaining)} remaining)`}
                          value={paymentInputs[settlement.restaurantId] || ''}
                          onChange={(e) => setPaymentInputs((m) => ({ ...m, [settlement.restaurantId]: e.target.value }))}
                          style={{ flex: 1, padding: '0.6rem', borderRadius: '0.5rem', border: '1px solid rgba(6,182,212,0.2)', background: 'transparent', color: '#f1f5f9' }}
                        />
                        <button disabled={savingPaymentFor !== null} onClick={() => { void savePayment(getCurrentMonthKey(), settlement.restaurantId); }} style={{ padding: '0.6rem 1rem', borderRadius: '0.5rem', background: 'linear-gradient(135deg,#10b981,#06b6d4)', color: 'white', fontWeight: 700, display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
                          <Plus size={16} />
                          {savingPaymentFor === settlement.restaurantId ? 'Saving…' : 'Add'}
                        </button>
                      </div>
                    );
                  })()}

                  {paymentError && (
                    <div role="alert" style={{ marginBottom: '0.75rem', padding: '0.6rem 0.75rem', borderRadius: '0.5rem', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.4)', color: '#fca5a5' }}>
                      {paymentError}
                    </div>
                  )}

                  {/* Payment History */}
                  {(() => {
                    const rawPayments = currentMonthData.paymentHistory || [];
                    // Only show payments with positive amounts
                    const payments = rawPayments.filter((p) => p && p.amount && p.amount > 0);
                    if (payments.length === 0) return null;

                    // Sort by timestamp (desc)
                    payments.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));

                    const installmentsCount = payments.length;
                    const paymentsTotal = payments.reduce((s: number, x: PaymentEntry) => s + (x.amount || 0), 0);
                    const isFullyPaid = currentMonthData.totalPaid >= currentMonthData.totalAmountDue;

                    return (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <p style={{ fontSize: '0.75rem', color: '#94a3b8', marginBottom: '0.5rem' }}>Payment History</p>
                          <div style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>{isFullyPaid ? 'Settled' : 'Partial'} — {installmentsCount} {installmentsCount > 1 ? 'installments' : 'installment'} • ₹{rupees(paymentsTotal)}</div>
                        </div>

                        {payments.map((p: PaymentEntry) => (
                          <div key={p.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem', borderRadius: '0.5rem', background: p.isAutoPayment ? 'rgba(34,197,94,0.15)' : 'rgba(15,23,42,0.4)' }}>
                            <div>
                              <div style={{ color: '#cbd5e1', fontSize: '0.875rem' }}>{format(new Date(typeof p.date === 'number' ? p.date : (p.date as Date).getTime()), 'dd MMM yyyy, HH:mm')}</div>
                              {p.isAutoPayment && (
                                <div style={{ fontSize: '0.7rem', color: '#22c55e', marginTop: '0.25rem', fontStyle: 'italic' }}>Auto-paid from Previous Cycle</div>
                              )}
                            </div>
                            <div style={{ fontWeight: 700, color: p.isAutoPayment ? '#22c55e' : '#10b981' }}>₹{rupees(p.amount)}</div>
                          </div>
                        ))}
                      </div>
                    );
                  })()}
                      </>
                    );
                  })()}
                </div>
                ) : (
                  <div style={{ padding: '1rem', textAlign: 'center', color: '#94a3b8' }}>
                    <p>Settlement data is being initialized...</p>
                  </div>
                )}

                {/* Past Settlements */}
                <div style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <p style={{ fontSize: '0.875rem', color: '#94a3b8' }}>Past Settlements</p>
                    <span style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>{pastSettlementPeriods.length} periods</span>
                  </div>
                  {pastSettlementPeriods.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {pastSettlementPeriods.map((period) => {
                        const pending = Math.max(0, period.totalAmountDue - period.totalPaid);
                        return (
                          <div key={period.period} style={{ display: 'grid', gridTemplateColumns: '1.2fr repeat(4, 1fr)', gap: '0.75rem', alignItems: 'center', padding: '0.75rem', borderRadius: '0.5rem', background: 'rgba(15,23,42,0.4)' }}>
                            <div>
                              <p style={{ color: '#f1f5f9', fontWeight: 800 }}>{period.period}</p>
                              <p style={{ color: '#94a3b8', fontSize: '0.75rem' }}>{period.installments} payment{period.installments === 1 ? '' : 's'}</p>
                            </div>
                            <div>
                              <p style={{ color: '#94a3b8', fontSize: '0.7rem' }}>Due</p>
                              <p style={{ color: '#f1f5f9', fontWeight: 700 }}>₹{rupees(period.totalAmountDue)}</p>
                            </div>
                            <div>
                              <p style={{ color: '#94a3b8', fontSize: '0.7rem' }}>Paid</p>
                              <p style={{ color: '#10b981', fontWeight: 700 }}>₹{rupees(period.totalPaid)}</p>
                            </div>
                            <div>
                              <p style={{ color: '#94a3b8', fontSize: '0.7rem' }}>Pending</p>
                              <p style={{ color: pending > 0 ? '#ef4444' : '#10b981', fontWeight: 700 }}>₹{rupees(pending)}</p>
                            </div>
                            <Badge variant={period.status === 'Paid' ? 'success' : period.status === 'Processing' ? 'warning' : 'error'}>
                              {period.status}
                            </Badge>
                            {pending > 0 && period.status !== 'Paid' && (
                              <div style={{ gridColumn: '1 / -1', display: 'flex', gap: '0.5rem' }}>
                                <input
                                  type="number"
                                  aria-label={`Add payment for ${period.period}`}
                                  placeholder={`Add payment (₹${rupees(pending)} pending)`}
                                  value={paymentInputs[`past_${period.period}`] || ''}
                                  onChange={(e) => setPaymentInputs((m) => ({ ...m, [`past_${period.period}`]: e.target.value }))}
                                  style={{ flex: 1, padding: '0.5rem', borderRadius: '0.5rem', border: '1px solid rgba(6,182,212,0.2)', background: 'transparent', color: '#f1f5f9' }}
                                />
                                <button
                                  type="button"
                                  disabled={savingPaymentFor !== null}
                                  onClick={() => { void savePayment(period.period, `past_${period.period}`); }}
                                  style={{ padding: '0.5rem 0.9rem', borderRadius: '0.5rem', background: 'linear-gradient(135deg,#10b981,#06b6d4)', color: 'white', fontWeight: 700 }}
                                >
                                  {savingPaymentFor === `past_${period.period}` ? 'Saving…' : 'Add payment'}
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <p style={{ color: '#64748b', fontSize: '0.875rem' }}>No previous settlement periods yet.</p>
                  )}
                </div>

                {/* All Payments Ledger */}
                <div style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                    <p style={{ fontSize: '0.875rem', color: '#94a3b8' }}>All Registered Payments</p>
                    <span style={{ fontSize: '0.75rem', color: '#cbd5e1' }}>₹{rupees(allSettlementPayments.reduce((sum, payment) => sum + (payment.amount || 0), 0))}</span>
                  </div>
                  {allSettlementPayments.length > 0 ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {allSettlementPayments.map((payment) => (
                        <div key={`${payment.period}_${payment.id}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.6rem', borderRadius: '0.5rem', background: payment.isAutoPayment ? 'rgba(34,197,94,0.15)' : 'rgba(15,23,42,0.4)' }}>
                          <div>
                            <div style={{ color: '#cbd5e1', fontSize: '0.875rem' }}>
                              {format(new Date(typeof payment.date === 'number' ? payment.date : (payment.date as Date).getTime()), 'dd MMM yyyy, HH:mm')}
                            </div>
                            <div style={{ fontSize: '0.7rem', color: payment.isAutoPayment ? '#22c55e' : '#94a3b8', marginTop: '0.25rem' }}>
                              {payment.period}{payment.isAutoPayment ? ' • Auto-applied additional amount' : ' • Manual payment'}
                            </div>
                          </div>
                          <div style={{ fontWeight: 800, color: payment.isAutoPayment ? '#22c55e' : '#10b981' }}>₹{rupees(payment.amount)}</div>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p style={{ color: '#64748b', fontSize: '0.875rem' }}>No payments registered yet.</p>
                  )}
                </div>
              </div>
            ) : activeTab === 'settlement' ? (
              <div className="text-center py-8 text-gray-600">
                <p>No settlement data for this restaurant yet.</p>
              </div>
            ) : null}

            {activeTab === 'settings' && (
              <div style={{ padding: '1rem', borderRadius: '0.75rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(56,189,248,0.08)' }}>
                <p style={{ fontSize: '0.875rem', color: '#94a3b8', marginBottom: '0.5rem' }}>Restaurant State</p>
                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.75rem' }}>
                  {(['Off', 'Inactive', 'Active'] as RestaurantStatus[]).map((s) => (
                      <button
                      key={s}
                      onClick={() => {
                        if (restaurant) setRestaurantStatus(restaurant.id, s);
                      }}
                      style={{
                        padding: '0.5rem 0.75rem',
                        borderRadius: '0.5rem',
                        border: restaurant?.status === s ? '2px solid rgba(99,102,241,0.6)' : '1px solid rgba(99,102,241,0.12)',
                        background: restaurant?.status === s ? 'linear-gradient(135deg,#6366f1,#8b5cf6)' : 'transparent',
                        color: restaurant?.status === s ? 'white' : '#cbd5e1',
                        cursor: 'pointer',
                      }}
                    >
                      {s}
                    </button>
                  ))}
                </div>

                <div style={{ marginTop: '0.5rem' }}>
                  <p style={{ fontSize: '0.875rem', color: '#94a3b8' }}>Current status: <strong style={{ color: '#f1f5f9' }}>{restaurant?.status}</strong></p>
                </div>
              </div>
            )}
            {activeTab === 'settings' && restaurant && <PlatformFeeCard restaurantId={restaurant.id} />}
            {activeTab === 'settings' && restaurant && <PayoutAccountCard restaurantId={restaurant.id} />}
            {activeTab === 'settings' && restaurant && <PostpaidCard restaurantId={restaurant.id} />}
            {activeTab === 'settings' && restaurant && <PublicDetailsCard restaurantId={restaurant.id} />}
            {activeTab === 'settings' && restaurant && <BrandingCard restaurantId={restaurant.id} />}
            {activeTab === 'settings' && restaurant && <MenuToolsCard restaurantId={restaurant.id} />}
          </div>
        </div>

        <Modal
          isOpen={accessHistoryRole !== null}
          onClose={() => setAccessHistoryRole(null)}
          title={`${accessHistoryRole === 'menuAccess' ? 'Menu' : accessHistoryRole === 'FinanceAccess' ? 'Finance' : accessHistoryRole === 'InventoryAccess' ? 'Inventory' : 'Staff'} old passcodes`}
        >
          {accessHistoryRole && (
            <div style={{ maxHeight: '60vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {accessCredentials.filter((credential) => credential.role === accessHistoryRole).length === 0 ? (
                <p style={{ color: '#94a3b8', fontSize: '0.875rem' }}>No old passcodes configured.</p>
              ) : (
                accessCredentials
                  .filter((credential) => credential.role === accessHistoryRole)
                  .map((credential) => (
                    <div key={credential.id} style={{ display: 'grid', gridTemplateColumns: '1fr auto', gap: '0.5rem', alignItems: 'center', padding: '0.6rem', borderRadius: '0.5rem', background: 'rgba(15,23,42,0.6)', border: '1px solid rgba(148,163,184,0.15)' }}>
                      {credential.secret ? (
                      <div style={{ display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                        <input
                          aria-label="Old passcode"
                          type={accessVisibility[`old:${credential.id}`] ? 'text' : 'password'}
                          value={credential.secret}
                          readOnly
                          style={{ minWidth: 0, flex: 1, padding: '0.55rem', borderRadius: '0.4rem', border: '1px solid rgba(148,163,184,0.25)', background: 'rgba(15,23,42,0.7)', color: '#f1f5f9' }}
                        />
                        <button
                          type="button"
                          aria-label="Show old passcode"
                          onClick={() => setAccessVisibility((values) => ({ ...values, [`old:${credential.id}`]: !values[`old:${credential.id}`] }))}
                          style={{ border: 'none', background: 'none', color: '#94a3b8', cursor: 'pointer' }}
                        >
                          {accessVisibility[`old:${credential.id}`] ? <EyeOff size={16} /> : <Eye size={16} />}
                        </button>
                      </div>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: '0.8rem' }}>Passcode set (hidden)</span>
                      )}
                      <button
                        type="button"
                        aria-label="Delete old passcode"
                        disabled={accessSaving}
                        onClick={() => void removeAccessCredential(credential)}
                        style={{ border: 'none', background: 'none', color: '#f87171', cursor: 'pointer' }}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))
              )}
            </div>
          )}
        </Modal>

        {selectedTransaction && (
          <Modal
            isOpen={!!selectedTransaction}
            onClose={() => setSelectedTransaction(null)}
            title="Transaction Details"
          >
            <div className="space-y-6">
              <div className="grid grid-cols-2 gap-6">
                <div>
                  <p className="text-sm text-gray-600">Order ID</p>
                  <p className="text-lg font-semibold text-gray-900">{selectedTransaction.orderId}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Customer ID</p>
                  <p className="text-lg font-semibold text-gray-900">{selectedTransaction.customerId}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Reference ID</p>
                  <p className="text-lg font-semibold text-gray-900 font-mono text-xs">{selectedTransaction.referenceId}</p>
                </div>
                <div>
                  <p className="text-sm text-gray-600">Payment Method</p>
                  <p className="text-lg font-semibold text-gray-900">{selectedTransaction.paymentMethod}</p>
                </div>
              </div>

              <div className="border-t pt-4">
                <h3 className="font-bold text-gray-900 mb-4">Payment Breakdown</h3>
                <div className="space-y-2 text-sm">
                  <div className="flex justify-between font-semibold">
                    <span className="text-gray-700">Gross Amount</span>
                    <span className="text-gray-900">₹{rupees(selectedTransaction.grossAmount)}</span>
                  </div>
                  <div className="flex justify-between pl-4 border-l-2 border-emerald-300">
                    <span className="text-gray-600">Restaurant Receivable</span>
                    <span className="text-gray-700">₹{rupees(selectedTransaction.restaurantReceivable)}</span>
                  </div>
                  
                  <div className="mt-3 pt-3 border-t">
                    <div className="flex justify-between font-semibold text-emerald-700">
                      <span>Platform Fee (Before Fees)</span>
                      <span>₹{rupees(selectedTransaction.platformFee)}</span>
                    </div>
                  </div>

                  <div className="pl-4 text-xs space-y-1">
                    <div className="flex justify-between text-gray-600">
                      <span>Less: Razorpay Fee (online only, 2% + 18% of 2%)</span>
                      <span className="text-red-600 font-semibold">-₹{rupees(selectedTransaction.razorpayFee)}</span>
                    </div>
                    <div className="flex justify-between text-gray-600">
                      <span>Less: tax on platform fee (as billed; older orders 18% on net)</span>
                      <span className="text-red-600 font-semibold">-₹{rupees(selectedTransaction.gst)}</span>
                    </div>
                  </div>

                  <div className="flex justify-between pl-4 pt-3 border-t text-sm font-bold text-cyan-600">
                    <span>Net Platform Earnings</span>
                    <span>₹{rupees(selectedTransaction.netPlatformEarnings)}</span>
                  </div>
                </div>
              </div>

              <div className="flex justify-between items-center pt-4 border-t">
                <span className="font-semibold text-gray-900">Status</span>
                <Badge
                  variant={
                    selectedTransaction.status === 'Paid'
                      ? 'success'
                      : selectedTransaction.status === 'Failed'
                        ? 'error'
                        : 'warning'
                  }
                >
                  {selectedTransaction.status}
                </Badge>
              </div>
            </div>
          </Modal>
        )}
      </div>
    </AppLayout>
  );
};

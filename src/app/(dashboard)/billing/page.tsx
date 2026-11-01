'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';

type TimeRange = 'TODAY' | 'WEEKLY' | 'MONTHLY' | 'YEARLY';

interface StatsData {
    totalBills: number;
    totalRevenue: number;
    avgOrderValue: number;
    cashRevenue: number;
    upiRevenue: number;
    cardRevenue: number;
    totalDiscount: number;
    totalTax: number;
    activeFloorValue: number;
    activeTablesCount: number;
    topDishes: { name: string; qty: number; revenue: number }[];
    chartData: { label: string; count: number; revenue: number }[];
    recentBills: {
        id: string;
        tableCode: string;
        grandTotal: number;
        closedAt: string;
        paymentMethod: string;
    }[];
}

export default function BillingDashboard() {
    const [stats, setStats] = useState<StatsData | null>(null);
    const [loading, setLoading] = useState(true);
    const [mounted, setMounted] = useState(false);
    const [timeRange, setTimeRange] = useState<TimeRange>('TODAY');

    const fetchStats = useCallback(async () => {
        setLoading(true);
        try {
            const [tablesRes, ordersRes] = await Promise.all([
                fetch('/api/tables'),
                fetch('/api/orders?status=CLOSED&limit=200'),
            ]);
            const [tablesData, ordersData] = await Promise.all([
                tablesRes.json(),
                ordersRes.json(),
            ]);

            const orders = ordersData.orders || [];

            const now = new Date();
            let startDate = new Date();

            if (timeRange === 'TODAY') {
                startDate.setHours(0, 0, 0, 0);
            } else if (timeRange === 'WEEKLY') {
                startDate.setDate(now.getDate() - 7);
                startDate.setHours(0, 0, 0, 0);
            } else if (timeRange === 'MONTHLY') {
                startDate.setDate(now.getDate() - 30);
                startDate.setHours(0, 0, 0, 0);
            } else if (timeRange === 'YEARLY') {
                startDate = new Date(now.getFullYear(), 0, 1);
            }

            const filteredOrders = orders.filter((o: any) => {
                const closedAt = o.closedAt ? new Date(o.closedAt) : new Date(o.updatedAt);
                return closedAt >= startDate;
            });

            const totalRev = filteredOrders.reduce((sum: number, o: any) => sum + Number(o.grandTotal || 0), 0);
            const count = filteredOrders.length;
            const aov = count > 0 ? Math.round(totalRev / count) : 0;

            let cashRev = 0;
            let upiRev = 0;
            let cardRev = 0;

            filteredOrders.forEach((o: any) => {
                const amt = Number(o.grandTotal || 0);
                if (o.paymentMethod === 'UPI') upiRev += amt;
                else if (o.paymentMethod === 'CARD') cardRev += amt;
                else cashRev += amt;
            });

            // Calculate active running orders on tables
            const tables = tablesData.tables || [];
            let activeFloorValue = 0;
            let activeTablesCount = 0;

            tables.forEach((t: any) => {
                if (t.activeOrder && t.status !== 'VACANT') {
                    activeTablesCount++;
                    const items = t.activeOrder.items || [];
                    const sub = items.reduce((sum: number, it: any) => sum + (Number(it.priceSnapshot || it.price || 0) * Number(it.quantity || 1)), 0);
                    activeFloorValue += Math.round(sub * 1.05);
                }
            });

            // Top Selling Dishes
            const dishMap: Record<string, { name: string; qty: number; revenue: number }> = {};
            filteredOrders.forEach((o: any) => {
                (o.items || []).forEach((item: any) => {
                    const name = item.itemName || item.name || 'Menu Dish';
                    const qty = Number(item.quantity || 1);
                    const price = Number(item.price || item.priceSnapshot || 0);
                    if (!dishMap[name]) {
                        dishMap[name] = { name, qty: 0, revenue: 0 };
                    }
                    dishMap[name].qty += qty;
                    dishMap[name].revenue += price * qty;
                });
            });

            const topDishes = Object.values(dishMap)
                .sort((a, b) => b.qty - a.qty)
                .slice(0, 5);

            const totalDiscount = filteredOrders.reduce((sum: number, o: any) => sum + Number(o.discountAmount || 0), 0);
            const totalTax = filteredOrders.reduce((sum: number, o: any) => sum + Number(o.gstAmount || 0), 0);

            setStats({
                totalBills: count,
                totalRevenue: totalRev,
                avgOrderValue: aov,
                cashRevenue: cashRev,
                upiRevenue: upiRev,
                cardRevenue: cardRev,
                totalDiscount,
                totalTax,
                activeFloorValue,
                activeTablesCount,
                topDishes,
                chartData: [],
                recentBills: orders.slice(0, 6).map((o: any) => ({
                    id: o.id,
                    tableCode: o.tableCode || o.table?.tableCode || '—',
                    grandTotal: Number(o.grandTotal || 0),
                    closedAt: o.closedAt || o.updatedAt,
                    paymentMethod: o.paymentMethod || 'CASH',
                })),
            });
        } catch (err) {
            console.error('[BILLING_DASHBOARD]', err);
        } finally {
            setLoading(false);
        }
    }, [timeRange]);

    useEffect(() => {
        setMounted(true);
        fetchStats();
    }, [fetchStats]);

    if (!mounted) return null;

    const timeRangeLabels: Record<TimeRange, string> = {
        TODAY: "Today's",
        WEEKLY: "This Week's",
        MONTHLY: "This Month's",
        YEARLY: "This Year's",
    };

    const totalCollected = (stats?.cashRevenue ?? 0) + (stats?.upiRevenue ?? 0) + (stats?.cardRevenue ?? 0);
    const r = 54;
    const circ = 2 * Math.PI * r;
    const totalDiv = totalCollected || 1;
    const cashDash = ((stats?.cashRevenue ?? 0) / totalDiv) * circ;
    const upiDash = ((stats?.upiRevenue ?? 0) / totalDiv) * circ;
    const cardDash = ((stats?.cardRevenue ?? 0) / totalDiv) * circ;

    const cashPct = Math.round(((stats?.cashRevenue ?? 0) / totalDiv) * 100);
    const upiPct = Math.round(((stats?.upiRevenue ?? 0) / totalDiv) * 100);
    const cardPct = Math.round(((stats?.cardRevenue ?? 0) / totalDiv) * 100);
    const digitalPct = Math.round((((stats?.upiRevenue ?? 0) + (stats?.cardRevenue ?? 0)) / totalDiv) * 100);

    return (
        <div className="h-full bg-zinc-50 flex flex-col overflow-y-auto font-sans text-zinc-800">

            {/* EXECUTIVE HEADER */}
            <header className="shrink-0 bg-white border-b border-zinc-200/80 px-6 md:px-8 py-5">
                <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-xl md:text-2xl font-bold text-zinc-900 tracking-tight">Executive Dashboard</h1>
                        <p className="text-xs text-zinc-500 font-medium mt-0.5">
                            Real-time Revenue Analytics & Billing Ledger
                        </p>
                    </div>

                    {/* TIME RANGE FILTER TABS */}
                    <div className="flex items-center gap-1.5 bg-zinc-100 p-1 rounded-xl border border-zinc-200/70">
                        {(['TODAY', 'WEEKLY', 'MONTHLY', 'YEARLY'] as TimeRange[]).map((range) => (
                            <button
                                key={range}
                                onClick={() => setTimeRange(range)}
                                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                                    timeRange === range
                                        ? 'bg-white text-emerald-800 font-bold shadow-xs'
                                        : 'text-zinc-500 hover:text-zinc-900'
                                }`}
                            >
                                {range === 'TODAY' ? 'Today' : range === 'WEEKLY' ? 'Weekly' : range === 'MONTHLY' ? 'Monthly' : 'Yearly'}
                            </button>
                        ))}
                    </div>
                </div>
            </header>

            {/* DASHBOARD CONTENT */}
            <main className="grow px-6 md:px-8 py-6 space-y-6 pb-28 md:pb-8">

                {/* 4 FINANCIAL KPI METRIC CARDS */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    
                    {/* Card 1: Net Sales */}
                    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs transition-all hover:border-zinc-300">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 font-mono">
                                {timeRangeLabels[timeRange]} Net Sales
                            </span>
                            <span className="w-2 h-2 rounded-full bg-emerald-500" />
                        </div>
                        <p className="text-2xl sm:text-3xl font-extrabold text-zinc-900 font-mono tracking-tight">
                            ₹{(stats?.totalRevenue ?? 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs font-medium text-emerald-700 mt-2 font-mono">
                            {stats?.totalBills ?? 0} Settled Bills
                        </p>
                    </div>

                    {/* Card 2: Average Order Value */}
                    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs transition-all hover:border-zinc-300">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 font-mono">
                                Avg Ticket Size (AOV)
                            </span>
                            <span className="w-2 h-2 rounded-full bg-blue-500" />
                        </div>
                        <p className="text-2xl sm:text-3xl font-extrabold text-zinc-900 font-mono tracking-tight">
                            ₹{(stats?.avgOrderValue ?? 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs font-medium text-zinc-500 mt-2 font-mono">
                            Average realization per bill
                        </p>
                    </div>

                    {/* Card 3: GST Tax Realized */}
                    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs transition-all hover:border-zinc-300">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 font-mono">
                                GST Tax Collected
                            </span>
                            <span className="w-2 h-2 rounded-full bg-indigo-500" />
                        </div>
                        <p className="text-2xl sm:text-3xl font-extrabold text-zinc-900 font-mono tracking-tight">
                            ₹{(stats?.totalTax ?? 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs font-medium text-zinc-500 mt-2 font-mono truncate">
                            CGST: ₹{Math.round((stats?.totalTax ?? 0) / 2).toLocaleString('en-IN')} • SGST: ₹{Math.round((stats?.totalTax ?? 0) / 2).toLocaleString('en-IN')}
                        </p>
                    </div>

                    {/* Card 4: Active Floor Load */}
                    <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 shadow-xs transition-all hover:border-zinc-300">
                        <div className="flex items-center justify-between mb-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 font-mono">
                                Live Floor Load
                            </span>
                            <span className="w-2 h-2 rounded-full bg-amber-500" />
                        </div>
                        <p className="text-2xl sm:text-3xl font-extrabold text-zinc-900 font-mono tracking-tight">
                            ₹{(stats?.activeFloorValue ?? 0).toLocaleString('en-IN')}
                        </p>
                        <p className="text-xs font-medium text-amber-700 mt-2 font-mono">
                            {stats?.activeTablesCount ?? 0} Table{stats?.activeTablesCount === 1 ? '' : 's'} Active (Running)
                        </p>
                    </div>

                </div>

                {/* MIDDLE ROW: UNIFIED PAYMENT SETTLEMENT & TOP DISHES */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">

                    {/* UNIFIED PAYMENT & REVENUE RECONCILIATION CARD (2 Columns Wide) */}
                    <div className="lg:col-span-2 bg-white border border-zinc-200/80 rounded-2xl p-6 shadow-xs flex flex-col justify-between">
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <div>
                                    <h2 className="text-sm font-bold text-zinc-900 tracking-tight">Payment & Tender Settlement</h2>
                                    <p className="text-xs text-zinc-500 mt-0.5">Cash drawer vs digital channel reconciliation</p>
                                </div>
                                <span className="text-[11px] font-mono font-semibold text-emerald-800 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-100">
                                    Audited Ledger
                                </span>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center mt-6">
                                {/* LEFT: DONUT RING CHART */}
                                <div className="flex flex-col items-center justify-center">
                                    <div className="relative w-40 h-40 flex items-center justify-center">
                                        <svg className="w-full h-full -rotate-90" viewBox="0 0 130 130">
                                            {/* Background track */}
                                            <circle
                                                cx="65"
                                                cy="65"
                                                r={r}
                                                className="stroke-zinc-100 fill-none"
                                                strokeWidth="13"
                                            />
                                            {/* Cash Arc */}
                                            {cashDash > 0 && (
                                                <circle
                                                    cx="65"
                                                    cy="65"
                                                    r={r}
                                                    fill="none"
                                                    stroke="#10B981"
                                                    strokeWidth="13"
                                                    strokeDasharray={`${cashDash} ${circ - cashDash}`}
                                                    strokeDashoffset={0}
                                                />
                                            )}
                                            {/* UPI Arc */}
                                            {upiDash > 0 && (
                                                <circle
                                                    cx="65"
                                                    cy="65"
                                                    r={r}
                                                    fill="none"
                                                    stroke="#6366F1"
                                                    strokeWidth="13"
                                                    strokeDasharray={`${upiDash} ${circ - upiDash}`}
                                                    strokeDashoffset={-cashDash}
                                                />
                                            )}
                                            {/* Card Arc */}
                                            {cardDash > 0 && (
                                                <circle
                                                    cx="65"
                                                    cy="65"
                                                    r={r}
                                                    fill="none"
                                                    stroke="#A855F7"
                                                    strokeWidth="13"
                                                    strokeDasharray={`${cardDash} ${circ - cardDash}`}
                                                    strokeDashoffset={-(cashDash + upiDash)}
                                                />
                                            )}
                                        </svg>
                                        <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                                            <span className="font-mono text-base font-extrabold text-zinc-900 tracking-tight">
                                                ₹{totalCollected.toLocaleString('en-IN')}
                                            </span>
                                            <span className="text-[9px] font-semibold text-zinc-400 uppercase tracking-wider mt-0.5">
                                                Total Settled
                                            </span>
                                        </div>
                                    </div>
                                    <p className="text-[11px] font-mono font-medium text-zinc-400 mt-2">
                                        {digitalPct}% Digital • {100 - digitalPct}% Cash
                                    </p>
                                </div>

                                {/* RIGHT: DETAILED AUDIT LIST */}
                                <div className="space-y-3">
                                    <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 shrink-0" />
                                            <span className="text-zinc-700 font-sans font-medium">Cash In Drawer</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-bold text-zinc-900">₹{(stats?.cashRevenue ?? 0).toLocaleString('en-IN')}</span>
                                            <span className="text-[11px] text-zinc-400 font-sans">({cashPct}%)</span>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 shrink-0" />
                                            <span className="text-zinc-700 font-sans font-medium">UPI / QR Transfer</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-bold text-zinc-900">₹{(stats?.upiRevenue ?? 0).toLocaleString('en-IN')}</span>
                                            <span className="text-[11px] text-zinc-400 font-sans">({upiPct}%)</span>
                                        </div>
                                    </div>

                                    <div className="flex items-center justify-between text-xs font-mono p-2.5 rounded-xl bg-zinc-50 border border-zinc-100">
                                        <div className="flex items-center gap-2">
                                            <span className="w-2.5 h-2.5 rounded-full bg-purple-500 shrink-0" />
                                            <span className="text-zinc-700 font-sans font-medium">Card / POS Swipe</span>
                                        </div>
                                        <div className="flex items-center gap-1.5">
                                            <span className="font-bold text-zinc-900">₹{(stats?.cardRevenue ?? 0).toLocaleString('en-IN')}</span>
                                            <span className="text-[11px] text-zinc-400 font-sans">({cardPct}%)</span>
                                        </div>
                                    </div>

                                    <div className="pt-2 border-t border-zinc-100 flex justify-between items-center text-xs text-zinc-500">
                                        <span>Tax Realized (GST):</span>
                                        <span className="font-mono font-bold text-zinc-800">₹{(stats?.totalTax ?? 0).toLocaleString('en-IN')}</span>
                                    </div>
                                    <div className="flex justify-between items-center text-xs text-zinc-500">
                                        <span>Discounts Waived:</span>
                                        <span className="font-mono font-bold text-zinc-800">₹{(stats?.totalDiscount ?? 0).toLocaleString('en-IN')}</span>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* TOP SELLING DISHES (1 Column Wide) */}
                    <div className="bg-white border border-zinc-200/80 rounded-2xl p-6 shadow-xs flex flex-col justify-between">
                        <div>
                            <div className="flex items-center justify-between mb-1">
                                <h2 className="text-sm font-bold text-zinc-900 tracking-tight">Top Selling Dishes</h2>
                                <span className="text-[10px] font-semibold text-zinc-400 font-mono">
                                    {stats?.topDishes.length || 0} items
                                </span>
                            </div>
                            <p className="text-xs text-zinc-500 mb-4">Fastest-moving menu items today</p>

                            <div className="space-y-3">
                                {(!stats?.topDishes || stats.topDishes.length === 0) ? (
                                    <div className="h-44 flex flex-col items-center justify-center text-center text-zinc-400 text-xs">
                                        <span>No settled dish orders yet</span>
                                        <span className="text-[10px] text-zinc-300 mt-1">Items will appear here as bills are closed</span>
                                    </div>
                                ) : (
                                    stats.topDishes.map((dish, i) => {
                                        const maxQty = stats.topDishes[0]?.qty || 1;
                                        const pct = Math.min(100, Math.round((dish.qty / maxQty) * 100));
                                        return (
                                            <div key={i} className="space-y-1">
                                                <div className="flex justify-between items-center text-xs">
                                                    <span className="font-medium text-zinc-800 flex items-center gap-2 truncate max-w-[170px]">
                                                        <span className="font-mono text-[10px] font-bold text-zinc-400 w-4 text-left shrink-0">
                                                            0{i + 1}
                                                        </span>
                                                        <span className="truncate">{dish.name}</span>
                                                    </span>
                                                    <div className="flex items-center gap-2 text-right">
                                                        <span className="text-[11px] font-semibold text-zinc-600 bg-zinc-100 px-1.5 py-0.5 rounded">
                                                            {dish.qty} sold
                                                        </span>
                                                        <span className="font-bold font-mono text-zinc-900">₹{dish.revenue.toLocaleString('en-IN')}</span>
                                                    </div>
                                                </div>
                                                <div className="w-full h-1 bg-zinc-100 rounded-full overflow-hidden">
                                                    <div
                                                        className="h-full bg-emerald-600 rounded-full"
                                                        style={{ width: `${pct}%` }}
                                                    />
                                                </div>
                                            </div>
                                        );
                                    })
                                )}
                            </div>
                        </div>

                        <div className="pt-3 border-t border-zinc-100 mt-4 flex items-center justify-between text-[11px] text-zinc-400 font-mono">
                            <span>Kitchen volume ranking</span>
                            <span className="font-bold text-emerald-700">Live</span>
                        </div>
                    </div>

                </div>

                {/* BOTTOM ROW: NAVIGATION & RECENT BILLS */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">

                    {/* QUICK ACTION CARDS */}
                    <div className="space-y-3">
                        <Link
                            href="/billing/pos"
                            className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex items-center justify-between hover:border-emerald-600 transition-all shadow-xs group"
                        >
                            <div>
                                <p className="text-sm font-bold text-zinc-900 group-hover:text-emerald-700 transition-colors">Start Quick Billing</p>
                                <p className="text-xs text-zinc-500 mt-0.5">Instant cashier table order terminal</p>
                            </div>
                            <div className="w-8 h-8 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center group-hover:translate-x-1 transition-transform text-sm font-bold">
                                →
                            </div>
                        </Link>

                        <Link
                            href="/billing/history"
                            className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex items-center justify-between hover:border-zinc-400 transition-all shadow-xs group"
                        >
                            <div>
                                <p className="text-sm font-bold text-zinc-900">Sales Ledger & History</p>
                                <p className="text-xs text-zinc-500 mt-0.5">Audit past bills & reprint receipts</p>
                            </div>
                            <div className="w-8 h-8 rounded-full bg-zinc-100 text-zinc-600 flex items-center justify-center group-hover:translate-x-1 transition-transform text-sm font-bold">
                                →
                            </div>
                        </Link>
                    </div>

                    {/* RECENT SETTLED INVOICES */}
                    <div className="md:col-span-2 bg-white rounded-2xl border border-zinc-200/80 shadow-xs overflow-hidden">
                        <div className="px-6 py-4 border-b border-zinc-200/80 flex items-center justify-between">
                            <h2 className="text-xs font-bold uppercase tracking-wider text-zinc-700">Recent Settled Invoices</h2>
                            <Link href="/billing/history" className="text-xs font-semibold text-emerald-800 hover:underline">
                                View Full Ledger →
                            </Link>
                        </div>

                        {loading ? (
                            <div className="py-12 flex items-center justify-center">
                                <div className="w-6 h-6 border-2 border-zinc-200 border-t-emerald-700 rounded-full animate-spin" />
                            </div>
                        ) : !stats?.recentBills.length ? (
                            <div className="py-12 text-center">
                                <p className="text-xs font-semibold text-zinc-400">No settled bills yet in this timeframe.</p>
                            </div>
                        ) : (
                            <div className="divide-y divide-zinc-100">
                                {stats.recentBills.map((bill) => (
                                    <div key={bill.id} className="px-6 py-3.5 flex items-center justify-between hover:bg-zinc-50/80 transition-colors">
                                        <div className="flex items-center gap-3">
                                            <span className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                                                bill.paymentMethod === 'CASH' ? 'bg-emerald-50 text-emerald-700' : 'bg-blue-50 text-blue-700'
                                            }`}>
                                                {bill.paymentMethod}
                                            </span>
                                            <div>
                                                <p className="text-xs font-bold text-zinc-900">Table {bill.tableCode}</p>
                                                <p className="text-[10px] text-zinc-400 font-mono">
                                                    {new Date(bill.closedAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}
                                                </p>
                                            </div>
                                        </div>
                                        <span className="text-sm font-bold font-mono text-zinc-900">₹{bill.grandTotal.toLocaleString('en-IN')}</span>
                                    </div>
                                ))}
                            </div>
                        )}
                    </div>

                </div>

            </main>
        </div>
    );
}

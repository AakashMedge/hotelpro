'use client';

import { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';

// ============================================
// Types
// ============================================

interface TableData {
    id: string;
    tableCode: string;
    capacity: number;
    status: string;
    section?: string;
    draftCount?: number;
    activeOrder?: {
        id: string;
        grandTotal: number;
        itemCount: number;
        createdAt: string;
        status?: string;
    };
}

type FilterType = 'ALL' | 'VACANT' | 'ACTIVE';

const getTimeAgo = (dateStr: string) => {
    const diff = Date.now() - new Date(dateStr).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return 'just now';
    if (mins < 60) return `${mins}m`;
    return `${Math.floor(mins / 60)}h ${mins % 60}m`;
};

export default function BillingPOSPage() {
    const searchParams = useSearchParams();
    const [tables, setTables] = useState<TableData[]>([]);
    const [loading, setLoading] = useState(true);
    const [activeFilter, setActiveFilter] = useState<FilterType>('ALL');
    const [activeSection, setActiveSection] = useState<string>('ALL');
    const [notification, setNotification] = useState<string | null>(null);
    const [mounted, setMounted] = useState(false);
    const [cleaningId, setCleaningId] = useState<string | null>(null);

    const fetchTables = useCallback(async () => {
        try {
            const tablesRes = await fetch(`/api/tables?t=${Date.now()}`, { cache: 'no-store' });
            const tablesData = await tablesRes.json();

            if (tablesData.success) {
                const mapped: TableData[] = tablesData.tables.map((t: Record<string, unknown>) => {
                    // Use the activeOrder already embedded in the tables API response.
                    // The tables API already filters out CLOSED/CANCELLED orders at the DB level,
                    // so this is always accurate — no stale state possible.
                    const embeddedOrder = (t.activeOrder as Record<string, unknown> | null) || null;

                    let draftCount = 0;
                    if (typeof window !== 'undefined' && !embeddedOrder) {
                        // Only show draft badge if there's no active DB order
                        try {
                            const saved = localStorage.getItem(`hotelpro_draft_cart_${t.id}`) || localStorage.getItem(`hotelpro_draft_cart_${t.tableCode}`);
                            if (saved) {
                                const parsed = JSON.parse(saved);
                                if (Array.isArray(parsed) && parsed.length > 0) {
                                    draftCount = parsed.reduce((sum: number, item: Record<string, unknown>) => sum + (Number(item.quantity) || 1), 0);
                                }
                            }
                        } catch {}
                    }

                    return {
                        id: t.id,
                        tableCode: t.tableCode,
                        capacity: t.capacity || 4,
                        status: t.status,
                        section: t.section || 'Main Floor',
                        draftCount,
                        activeOrder: embeddedOrder ? {
                            id: String(embeddedOrder.id),
                            grandTotal: Number(embeddedOrder.grandTotal != null ? embeddedOrder.grandTotal : (embeddedOrder.items as any[])?.reduce((s: number, i: any) => s + Number(i.priceSnapshot || 0) * Number(i.quantity || 1), 0) || 0),
                            itemCount: (embeddedOrder.items as any[])?.length || 0,
                            createdAt: String(embeddedOrder.createdAt),
                            status: String(embeddedOrder.status || 'NEW'),
                        } : undefined,
                    };
                });
                mapped.sort((a, b) => a.tableCode.localeCompare(b.tableCode, undefined, { numeric: true }));
                setTables(mapped);
            }
        } catch (err) {
            console.error('[BILLING_POS]', err);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        setMounted(true);
        fetchTables();
        const interval = setInterval(fetchTables, 5000);

        // Re-fetch immediately when tab becomes visible again (e.g. after printing)
        const handleVisibility = () => {
            if (document.visibilityState === 'visible') fetchTables();
        };
        document.addEventListener('visibilitychange', handleVisibility);

        return () => {
            clearInterval(interval);
            document.removeEventListener('visibilitychange', handleVisibility);
        };
    }, [fetchTables]);

    // Force immediate refresh when navigating back from bill settlement (settled param changes)
    const settledParam = searchParams?.get('settled');
    useEffect(() => {
        if (settledParam) fetchTables();
    }, [settledParam, fetchTables]);

    const handleClean = async (tableId: string) => {
        setCleaningId(tableId);
        try {
            await fetch(`/api/tables/${tableId}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'VACANT' }),
            });
            setNotification('Table reset to vacant');
            fetchTables();
        } finally {
            setCleaningId(null);
        }
    };

    // Extract unique sections dynamically
    const sections = useMemo(() => {
        const set = new Set<string>();
        tables.forEach(t => {
            if (t.section) set.add(t.section);
        });
        const list = Array.from(set);
        list.sort();
        return ['ALL', ...list];
    }, [tables]);

    const counts = useMemo(() => ({
        VACANT: tables.filter(t => !t.activeOrder && t.status !== 'DIRTY').length,
        ACTIVE: tables.filter(t => !!t.activeOrder).length,
    }), [tables]);

    const filtered = useMemo(() => {
        return tables.filter(t => {
            const matchesStatus = activeFilter === 'ALL'
                ? true
                : activeFilter === 'VACANT'
                ? (!t.activeOrder && t.status !== 'DIRTY')
                : (!!t.activeOrder);

            const matchesSection = activeSection === 'ALL' || (t.section || 'Main Floor') === activeSection;

            return matchesStatus && matchesSection;
        });
    }, [tables, activeFilter, activeSection]);

    const getCleanTableCode = (code?: string) => {
        if (!code) return 'Table';
        return String(code).replace(/\s*\([^)]*\)/g, '').trim();
    };

    if (!mounted) return null;

    if (loading && tables.length === 0) return (
        <div className="h-full flex items-center justify-center bg-[#F8F9FA]">
            <div className="flex flex-col items-center gap-3">
                <div className="w-7 h-7 border-2 border-zinc-200 border-t-[#065F46] rounded-full animate-spin" />
                <span className="text-xs font-medium text-zinc-500">Loading tables...</span>
            </div>
        </div>
    );

    const filters: { key: FilterType; label: string; count: number }[] = [
        { key: 'ALL', label: 'All Tables', count: tables.length },
        { key: 'ACTIVE', label: 'Occupied', count: counts.ACTIVE },
        { key: 'VACANT', label: 'Available', count: counts.VACANT },
    ];

    return (
        <div className="h-full bg-[#F8F9FA] flex flex-col overflow-hidden font-sans text-zinc-800">

            {/* HEADER */}
            <header className="shrink-0 bg-white border-b border-zinc-200/80 px-6 md:px-8 py-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 mb-3">
                    <div>
                        <h1 className="text-2xl font-bold text-zinc-900 tracking-tight">Billing POS</h1>
                        <p className="text-xs text-zinc-500 font-normal mt-0.5">
                            {tables.length} tables · Select a table to bill or view live order
                        </p>
                    </div>

                    <div className="flex items-center gap-3 bg-zinc-50 px-3 py-1.5 rounded-lg border border-zinc-200/80">
                        <span className="flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <span className="w-2 h-2 bg-emerald-600 rounded-full" />{counts.ACTIVE} Occupied
                        </span>
                        <span className="flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                            <span className="w-2 h-2 bg-zinc-300 rounded-full" />{counts.VACANT} Available
                        </span>
                    </div>
                </div>

                {/* Section / Floor Filter Pills & Status Filter Pills */}
                <div className="flex flex-col gap-2">
                    {sections.length > 1 && (
                        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
                            <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider mr-1 shrink-0">Floor:</span>
                            {sections.map(sec => (
                                <button
                                    key={sec}
                                    onClick={() => setActiveSection(sec)}
                                    className={`px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${
                                        activeSection === sec
                                            ? 'bg-zinc-900 text-white shadow-2xs'
                                            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80'
                                    }`}
                                >
                                    {sec === 'ALL' ? 'All Floors' : sec}
                                </button>
                            ))}
                        </div>
                    )}

                    <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                        <span className="text-[11px] font-bold text-zinc-400 uppercase tracking-wider mr-1 shrink-0">Status:</span>
                        {filters.map(f => (
                            <button
                                key={f.key}
                                onClick={() => setActiveFilter(f.key)}
                                className={`px-3.5 py-1 rounded-lg text-xs font-medium transition-all ${
                                    activeFilter === f.key
                                        ? 'bg-[#065F46] text-white font-semibold shadow-2xs'
                                        : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/80'
                                }`}
                            >
                                {f.label} ({f.count})
                            </button>
                        ))}
                    </div>
                </div>

                {/* Toast Notification */}
                <AnimatePresence>
                    {notification && (
                        <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden mt-3">
                            <div className="bg-zinc-900 text-white rounded-xl px-4 py-2.5 flex items-center justify-between text-xs font-medium">
                                <span>{notification}</span>
                                <button onClick={() => setNotification(null)} className="text-zinc-400 hover:text-white">Dismiss</button>
                            </div>
                        </motion.div>
                    )}
                </AnimatePresence>
            </header>

            {/* TABLE GRID */}
            <main className="grow overflow-y-auto px-6 md:px-8 py-6 no-scrollbar pb-24 md:pb-8">
                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
                    <AnimatePresence mode="popLayout">
                        {filtered.map((table) => {
                            const isBilled = table.activeOrder?.status === 'BILL_REQUESTED';
                            const isRunning = table.activeOrder && table.activeOrder.status !== 'BILL_REQUESTED';
                            const isOccupied = isRunning;
                            const isDirty = table.status === 'DIRTY';
                            const hasDraft = !table.activeOrder && (table.draftCount || 0) > 0;

                            return (
                                <motion.div
                                    key={table.id}
                                    layout
                                    initial={{ scale: 0.95, opacity: 0 }}
                                    animate={{ scale: 1, opacity: 1 }}
                                >
                                    {isDirty ? (
                                        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50/40 flex flex-col justify-between h-full shadow-2xs">
                                            <div>
                                                <div className="flex items-center justify-between mb-1.5">
                                                    <span className="text-xl font-bold text-zinc-900">{table.tableCode}</span>
                                                    <span className="w-2 h-2 rounded-full bg-amber-500" />
                                                </div>
                                                <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Needs Cleaning</p>
                                            </div>
                                            <button
                                                onClick={() => handleClean(table.id)}
                                                disabled={cleaningId === table.id}
                                                className="mt-3 w-full py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold rounded-lg transition-all"
                                            >
                                                {cleaningId === table.id ? 'Cleaning...' : 'Mark Available'}
                                            </button>
                                        </div>
                                    ) : (
                                        <Link
                                            href={table.activeOrder ? `/billing/pos/${table.id}?orderId=${table.activeOrder.id}` : `/billing/pos/${table.id}`}
                                            className={`p-4 rounded-xl border transition-all flex flex-col justify-between h-full shadow-2xs hover:border-zinc-300 ${
                                                isBilled
                                                    ? 'border-amber-300 bg-amber-50/30'
                                                    : isOccupied
                                                    ? 'border-emerald-200 bg-emerald-50/20'
                                                    : hasDraft
                                                    ? 'border-sky-300 bg-sky-50/20'
                                                    : 'border-zinc-200/80 bg-white'
                                            }`}
                                        >
                                            <div>
                                                <div className="flex items-center justify-between mb-1.5 gap-1">
                                                    <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                                                        <span className="text-xl font-bold text-zinc-900">{getCleanTableCode(table.tableCode)}</span>
                                                        {table.section && (
                                                            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-zinc-100 text-zinc-600 border border-zinc-200 uppercase tracking-tight shrink-0">
                                                                {table.section}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <span className={`w-2 h-2 rounded-full shrink-0 ${isBilled ? 'bg-amber-500 animate-pulse' : isOccupied ? 'bg-emerald-600' : hasDraft ? 'bg-sky-500' : 'bg-zinc-300'}`} />
                                                </div>

                                                <p className={`text-[10px] font-bold uppercase tracking-wider ${
                                                    isBilled 
                                                        ? 'text-amber-700 font-extrabold' 
                                                        : isOccupied 
                                                        ? 'text-emerald-700' 
                                                        : hasDraft 
                                                        ? 'text-sky-700' 
                                                        : 'text-zinc-400'
                                                }`}>
                                                    {isBilled ? 'Billed (Unpaid)' : isOccupied ? 'Occupied (Running)' : hasDraft ? 'Unsaved Draft' : 'Available'}
                                                </p>

                                                {table.activeOrder && (
                                                    <div className="mt-2 space-y-0.5">
                                                        <p className="text-[11px] font-medium text-zinc-500">
                                                            {table.activeOrder.itemCount} items · {getTimeAgo(table.activeOrder.createdAt)}
                                                        </p>
                                                        {table.activeOrder.grandTotal > 0 && (
                                                            <p className="text-sm font-bold text-zinc-900 mt-0.5">₹{table.activeOrder.grandTotal.toLocaleString('en-IN')}</p>
                                                        )}
                                                    </div>
                                                )}

                                                {hasDraft && !table.activeOrder && (
                                                    <div className="mt-2 space-y-0.5">
                                                        <p className="text-[11px] font-semibold text-sky-800">
                                                            {table.draftCount} items in draft
                                                        </p>
                                                    </div>
                                                )}

                                                {!table.activeOrder && !hasDraft && (
                                                    <p className="text-[11px] font-medium text-zinc-400 mt-1 truncate">
                                                        {table.section || 'Main Floor'} · {table.capacity} Seats
                                                    </p>
                                                )}
                                            </div>

                                            <div className="mt-3">
                                                <div className={`w-full text-center text-xs font-semibold py-2 rounded-lg transition-all ${
                                                    isBilled 
                                                        ? 'bg-amber-600 hover:bg-amber-700 text-white' 
                                                        : isOccupied 
                                                        ? 'bg-[#065F46] hover:bg-[#044E39] text-white' 
                                                        : hasDraft 
                                                        ? 'bg-sky-700 hover:bg-sky-800 text-white' 
                                                        : 'bg-zinc-900 hover:bg-zinc-800 text-white'
                                                }`}>
                                                    {isBilled ? 'Settle / Print Bill' : isOccupied ? 'Open Live Order' : hasDraft ? 'Resume Draft' : '+ New Bill'}
                                                </div>
                                            </div>
                                        </Link>
                                    )}
                                </motion.div>
                            );
                        })}
                    </AnimatePresence>
                </div>

                {filtered.length === 0 && (
                    <div className="bg-white border border-zinc-200/80 rounded-xl py-16 text-center">
                        <p className="text-xs font-medium text-zinc-500 mb-2">No tables found in this view.</p>
                        <button onClick={() => setActiveFilter('ALL')} className="text-xs font-semibold text-[#065F46] underline">
                            Show all tables
                        </button>
                    </div>
                )}
            </main>

            <style jsx global>{`
                .no-scrollbar::-webkit-scrollbar { display: none; }
                .no-scrollbar { -ms-overflow-style: none; scrollbar-width: none; }
            `}</style>
        </div>
    );
}

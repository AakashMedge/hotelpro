import { NextRequest, NextResponse } from 'next/server';
import { requireAuth } from '@/lib/auth/server';
import { getDb } from '@/lib/db';

/**
 * POST /api/orders/[id]/settle
 * Finalizes and closes an order. Also cancels ALL other ghost/stale orders
 * on the same table so the table immediately becomes VACANT on the POS floor map.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
    try {
        const user = await requireAuth();
        const { id: orderId } = await params;

        if (!orderId) {
            return NextResponse.json({ success: false, error: 'Order ID is required' }, { status: 400 });
        }

        const db = getDb();
        const order = await (db.order as any).findFirst({
            where: { id: orderId, clientId: user.clientId },
        });

        if (!order) {
            return NextResponse.json({ success: false, error: 'Order not found' }, { status: 404 });
        }

        const closedAt = new Date();

        // 1. Mark THIS order as CLOSED
        const updatedOrder = await (db.order as any).update({
            where: { id: order.id },
            data: {
                status: 'CLOSED',
                closedAt,
                settledById: user.id,
            },
        });

        // 2. Create or Update Payment record (registers revenue in Sales Ledger)
        await (db.payment as any).upsert({
            where: { orderId: order.id },
            update: {
                method: order.paymentMethod || 'CASH',
                amount: Number(order.grandTotal || 0),
                status: 'PAID',
            },
            create: {
                clientId: user.clientId,
                orderId: order.id,
                method: order.paymentMethod || 'CASH',
                amount: Number(order.grandTotal || 0),
                status: 'PAID',
            },
        });

        if (order.tableId) {
            // 3. Cancel ALL other ghost/stale orders on the same table
            //    (e.g. orphaned KOT saves, duplicate orders from retries)
            await (db.order as any).updateMany({
                where: {
                    tableId: order.tableId,
                    clientId: user.clientId,
                    id: { not: order.id },
                    status: { notIn: ['CLOSED', 'CANCELLED'] },
                },
                data: { status: 'CANCELLED' },
            });

            // 4. Set table back to VACANT
            await (db.table as any).update({
                where: { id: order.tableId },
                data: { status: 'VACANT' },
            });
        }

        return NextResponse.json({ success: true, order: updatedOrder });
    } catch (err: any) {
        console.error('[ORDER_SETTLE_API]', err);
        return NextResponse.json({ success: false, error: err.message || 'Internal error' }, { status: 500 });
    }
}

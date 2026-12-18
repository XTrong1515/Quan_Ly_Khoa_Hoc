import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Receipt, Wallet, Hash } from 'lucide-react';
import { AccountShell } from '@/components/layout/account-shell.jsx';
import { Reveal } from '@/components/reveal.jsx';
import { Seo } from '@/components/seo.jsx';
import { StatusBadge } from '@/components/ui/status-badge.jsx';
import { Button } from '@/components/ui/button.jsx';
import { api } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { PaymentIssueNotes } from '@/components/payment-issue-note.jsx';
import { formatVND, paymentLabel } from '@/lib/format';

function useTransactions() {
  return useQuery({
    queryKey: ['transactions'],
    queryFn: () => api.get('/api/transactions/me').then((r) => r.data.transactions),
    ...LIVE,
  });
}

export default function TransactionsPage() {
  const { data: transactions = [], isLoading, isLoadingError: isError, refetch } = useTransactions();

  const total = transactions.reduce((sum, t) => (t.status === 'PAID' ? sum + Number(t.amount) : sum), 0);

  return (
    <AccountShell title="Giao dịch" desc="Những đơn đã trả tiền và các khoản hoàn lại">
      <Seo title="Lịch sử giao dịch — LearningJS" />

      {!isLoading && transactions.length > 0 && (
        <Reveal>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-7 max-w-xl">
            <div className="card p-5 flex items-center gap-4">
              <div className="w-11 h-11 rounded-lg bg-accent/10 text-accent grid place-items-center flex-shrink-0">
                <Wallet className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-1">Tổng đã thanh toán</p>
                <p className="font-mono font-semibold tracking-tight text-[24px] text-ink leading-none tabular-nums">{formatVND(total)}</p>
              </div>
            </div>
            <div className="card p-5 flex items-center gap-4">
              <div className="w-11 h-11 rounded-sm border border-edge bg-accent text-accent-ink grid place-items-center flex-shrink-0">
                <Hash className="w-5 h-5" aria-hidden="true" />
              </div>
              <div>
                <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-1">Số giao dịch</p>
                <p className="font-mono font-semibold tracking-tight text-[24px] text-ink leading-none tabular-nums">{transactions.length}</p>
              </div>
            </div>
          </div>
        </Reveal>
      )}

      {isLoading ? (
        <div className="space-y-2" aria-hidden="true">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="card p-4 animate-pulse motion-reduce:animate-none h-16" />
          ))}
        </div>
      ) : isError ? (
        <div className="card p-10 text-center">
          <p className="text-sm text-ink-2 mb-4">Không tải được lịch sử giao dịch. Kiểm tra kết nối rồi thử lại.</p>
          <Button variant="ghost" onClick={() => refetch()}>Thử lại</Button>
        </div>
      ) : transactions.length === 0 ? (
        <div className="card relative overflow-hidden py-20 px-6 text-center">
          <div className="absolute inset-0 bg-grid mask-fade-y pointer-events-none opacity-60" aria-hidden="true" />
          <div className="relative">
            <Receipt className="w-8 h-8 mx-auto mb-4 text-ink-3" aria-hidden="true" />
            <h3 className="font-display font-semibold text-[17px] mb-1.5">Chưa có giao dịch nào</h3>
            <p className="text-ink-2 text-[14px] mb-6">Đơn đã thanh toán và các khoản hoàn tiền sẽ hiện ở đây.</p>
            <Link to="/courses"><Button variant="ghost">Xem khóa học</Button></Link>
          </div>
        </div>
      ) : (
        <Reveal>
          <div className="card overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left">
                <thead>
                  <tr className="border-b border-line bg-bg-2">
                    <Th>Mã đơn</Th>
                    <Th>Ngày</Th>
                    <Th>Phương thức</Th>
                    <Th className="text-right">Số tiền</Th>
                    <Th>Trạng thái</Th>
                  </tr>
                </thead>
                <tbody>
                  {transactions.map((t) => (
                    <tr key={t.id} className="border-b border-line last:border-0 hover:bg-bg-2 transition-colors">
                      <td className="px-5 py-3.5">
                        <p className="font-mono font-semibold text-[13px] text-ink">{t.order_code}</p>
                        {t.transaction_id && (
                          <p className="font-mono text-[11px] text-ink-3 mt-0.5">TxnID: {t.transaction_id}</p>
                        )}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[13px] text-ink-2 whitespace-nowrap">
                        {new Date(t.paid_at ?? t.created_at).toLocaleDateString('vi-VN')}
                      </td>
                      <td className="px-5 py-3.5 font-mono text-[13px] text-ink-2">
                        {paymentLabel(t.payment_method, t.transaction_id)}
                      </td>
                      <td className="px-5 py-3.5 font-mono font-semibold text-[14px] text-ink text-right tabular-nums whitespace-nowrap">
                        {formatVND(t.amount)}
                      </td>
                      <td className="px-5 py-3.5">
                        <StatusBadge status={t.status} />
                        <PaymentIssueNotes issues={t.issues} className="mt-1.5 max-w-[240px]" />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </Reveal>
      )}
    </AccountShell>
  );
}

function Th({ children, className = '' }) {
  return (
    <th className={`px-5 py-3 font-mono text-[11px] font-semibold text-ink-3 uppercase tracking-[0.08em] ${className}`}>
      {children}
    </th>
  );
}

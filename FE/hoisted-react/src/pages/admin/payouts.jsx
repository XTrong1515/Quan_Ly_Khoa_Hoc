import { Fragment, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { X, Send, Check, Trash2, Percent, BellRing, ChevronDown } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Dialog } from '@/components/ui/dialog.jsx';
import { PayoutBadge } from '@/components/ui/payout-badge.jsx';
import { api, apiMessage } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { formatVND } from '@/lib/format';
import { cn } from '@/lib/utils';
import { askConfirm } from '@/lib/confirm';

const inputCls = 'field';
const fmtDate = (d) => (d ? new Date(d).toLocaleDateString('vi-VN') : '—');
const fmtTime = (d) => (d ? new Date(d).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' }) : '—');
const th = 'px-4 py-2.5 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] whitespace-nowrap';

const useSales = (params) => useQuery({
  queryKey: ['admin-payout-sales', params],
  queryFn: () => api.get('/api/admin/payouts/sales', { params }).then((r) => r.data.sales),
  ...LIVE,
});

function invalidate(qc) {
  qc.invalidateQueries({ queryKey: ['admin-payout-summary'] });
  qc.invalidateQueries({ queryKey: ['admin-payouts'] });
  qc.invalidateQueries({ queryKey: ['admin-payout-sales'] });
}

/** Đối soát & chi trả doanh thu giảng viên (mô hình marketplace). */
export default function AdminPayoutsPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState('UNPAID'); // UNPAID: từng đơn chưa trả · PENDING / PAID: khoản chi trả
  const [creating, setCreating] = useState(null);
  const [paying, setPaying] = useState(null);
  const [rating, setRating] = useState(null);
  const [recovering, setRecovering] = useState(null);

  const { data: summary, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['admin-payout-summary'],
    queryFn: () => api.get('/api/admin/payouts/summary').then((r) => r.data),
    ...LIVE,
  });
  const remind = useMutation({
    mutationFn: (i) => api.post('/api/admin/payouts/remind-bank', { instructorId: i.id }),
    onSuccess: (_, i) => toast.success(`Đã nhắc ${i.name} khai báo tài khoản ngân hàng`),
    onError: (err) => toast.error(apiMessage(err, 'Chưa gửi được lời nhắc. Thử lại sau giây lát.')),
  });

  const cancel = useMutation({
    mutationFn: (id) => api.delete(`/api/admin/payouts/${id}`),
    onSuccess: () => { toast.success('Đã hủy khoản chi trả'); invalidate(qc); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa hủy được khoản chi trả. Thử lại sau giây lát.')),
  });

  const t = summary?.totals;
  const cards = [
    ['Doanh thu khóa của giảng viên', t?.gross],
    ['Phí cổng thanh toán', t?.fees],
    ['Phần nền tảng (hoa hồng)', t?.platformShare],
    ['Phải trả giảng viên', t?.earned],
    ['Đã chi trả', t?.paidOut],
    ['Còn nợ (chưa chi)', t ? t.balance + t.pending : undefined],
  ];

  return (
    <div className="p-5 sm:p-8">
      <div className="mb-6">
        <h1 className="display text-[32px]">Đối soát & chi trả giảng viên</h1>
        <p className="text-[13px] text-ink-3 mt-1">
          Phí cổng {summary?.paymentFeePercent ?? '—'}% trừ trước khi chia · hoa hồng mặc định {summary?.defaultCommission ?? '—'}%
          · số liệu chốt theo từng đơn tại thời điểm thanh toán.
        </p>
        <p className="text-[13px] text-ink-2 mt-2 max-w-[80ch]">
          Học viên trả tiền về tài khoản nền tảng. Chọn đơn để tạo khoản chi trả, chuyển khoản cho giảng viên bằng app ngân hàng, rồi nhập mã giao dịch để ghi nhận.
        </p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-6">
        {cards.map(([label, value]) => (
          <div key={label} className="card p-4">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] mb-2">{label}</p>
            <p className="font-mono font-semibold text-[18px] text-ink tabular-nums">{value === undefined ? '…' : formatVND(value)}</p>
          </div>
        ))}
      </div>

      {isError && (
        <div className="card p-6 mb-6 text-center text-[13px] text-ink-2">
          Không tải được số liệu chi trả.
          <Button size="sm" variant="ghost" className="ml-3" onClick={() => refetch()}>Thử lại</Button>
        </div>
      )}

      <div className="card overflow-x-auto mb-8">
        <table className="w-full text-[13px] min-w-[860px]">
          <thead>
            <tr className="border-b border-line bg-bg-2">
              {['Giảng viên', 'Hoa hồng', 'Thu nhập', 'Đã trả', 'Chờ chuyển', 'Chưa chi trả', 'Tài khoản', ''].map((h) => (
                <th key={h} className="px-4 py-2.5 text-left font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em] whitespace-nowrap">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(summary?.instructors ?? []).map((i) => (
              <tr key={i.id} className="hover:bg-bg-2">
                <td className="px-4 py-3">
                  <p className="font-medium text-ink">{i.name}</p>
                  <p className="font-mono text-[12px] text-ink-3">{i.email}</p>
                </td>
                <td className="px-4 py-3">
                  <button onClick={() => setRating(i)} title="Đổi tỷ lệ riêng"
                    aria-label={`Hoa hồng ${i.commissionRate}% — đổi tỷ lệ riêng cho ${i.name}`}
                    className={cn('flex items-center gap-1 min-h-6 font-mono text-[12px] hover:text-accent', i.customRate ? 'text-accent' : 'text-ink-2')}>
                    {i.commissionRate}% <Percent className="w-3 h-3 opacity-50" />
                  </button>
                </td>
                <td className="px-4 py-3 font-mono text-[12px]">{formatVND(i.earned)}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-3">{formatVND(i.paidOut)}</td>
                <td className="px-4 py-3 font-mono text-[12px] text-accent">{i.pending ? formatVND(i.pending) : '—'}</td>
                <td className="px-4 py-3 font-mono text-[13px] font-semibold text-ink">
                  {formatVND(i.balance)}
                  {i.unpaidSales > 0 && <p className="text-[12px] font-normal text-ink-3">{i.unpaidSales} đơn</p>}
                  {i.debt > 0 && (
                    <button type="button" onClick={() => setRecovering(i)}
                      className="block text-left text-[12px] font-normal text-warn hover:underline">
                      nợ {formatVND(i.debt)} từ đơn hủy · ghi nhận đã thu
                    </button>
                  )}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-3 max-w-[200px] truncate" title={i.bank ?? ''}>
                  {i.bank ?? <span className="text-danger">Chưa có</span>}
                </td>
                <td className="px-4 py-3 text-right">
                  {i.balance > 0 && (i.bank ? (
                    <Button size="sm" onClick={() => setCreating(i)}><Send className="w-3.5 h-3.5" /> Chi trả</Button>
                  ) : (
                    <Button size="sm" variant="ghost" disabled={remind.isPending} onClick={() => remind.mutate(i)}>
                      <BellRing className="w-3.5 h-3.5" /> Nhắc nhập ngân hàng
                    </Button>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center gap-1 mb-3">
        {[['UNPAID', 'Đơn chưa chi trả'], ['PENDING', 'Chờ chuyển khoản'], ['PAID', 'Đã chuyển']].map(([v, l]) => (
          <button key={v} onClick={() => setTab(v)} aria-pressed={tab === v}
            className={cn('px-3 py-1.5 rounded-lg text-[12px] font-medium', tab === v ? 'bg-accent text-accent-ink ring-1 ring-inset ring-accent/30' : 'text-ink-2 hover:bg-bg-2')}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'UNPAID' ? <UnpaidSales /> : (
        <PayoutList status={tab} onPay={setPaying} onCancel={async (p) => {
          if (await askConfirm({
            title: 'Hủy khoản chi trả này?',
            body: `${formatVND(p.amount)} cho ${p.instructorName}. Các đơn trong khoản này quay lại danh sách chưa chi trả.`,
            confirmLabel: 'Hủy khoản chi trả', cancelLabel: 'Giữ lại',
          })) cancel.mutate(p.id);
        }} />
      )}

      {creating && <CreatePayoutModal instructor={creating} onClose={() => setCreating(null)} onDone={() => { setCreating(null); setTab('PENDING'); invalidate(qc); }} />}
      {paying && <MarkPaidModal payout={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); invalidate(qc); }} />}
      {recovering && <RecoverDebtModal instructor={recovering} onClose={() => setRecovering(null)} onDone={() => { setRecovering(null); invalidate(qc); }} />}
      {rating && <CommissionModal instructor={rating} defaultRate={summary?.defaultCommission} onClose={() => setRating(null)} onDone={() => { setRating(null); invalidate(qc); }} />}
    </div>
  );
}

/** Các khóa đã bán mà phần giảng viên còn nằm ở nền tảng — đơn mới thanh toán hiện ngay ở đây. */
function UnpaidSales() {
  const { data, isLoading, isLoadingError: isError, refetch } = useSales({ unpaid: 1 });
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-[13px] min-w-[980px]">
        <thead>
          <tr className="border-b border-line bg-bg-2">
            {['Thanh toán lúc', 'Đơn / người mua', 'Khóa học', 'Giảng viên', 'Giá bán', 'Phí cổng', 'Nền tảng giữ', 'Trả giảng viên'].map((h) => <th key={h} className={th}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {isLoading && <tr><td colSpan={8} className="px-4 py-6 text-center text-[12px] text-ink-3">Đang tải…</td></tr>}
          {isError && (
            <tr><td colSpan={8} className="px-4 py-6 text-center text-[13px] text-ink-2">
              Không tải được danh sách đơn. <Button size="sm" variant="ghost" className="ml-2" onClick={() => refetch()}>Thử lại</Button>
            </td></tr>
          )}
          {data?.length === 0 && <tr><td colSpan={8} className="px-4 py-6 text-center text-[12px] text-ink-3">Không còn đơn nào chưa chi trả</td></tr>}
          {(data ?? []).map((x) => (
            <tr key={x.id} className="hover:bg-bg-2">
              <td className="px-4 py-3 font-mono text-[12px] text-ink-2 whitespace-nowrap">{fmtTime(x.paidAt)}</td>
              <td className="px-4 py-3">
                <p className="font-mono text-[12px] text-accent whitespace-nowrap">{x.orderCode}</p>
                <p className="text-[12px] text-ink-3">{x.buyerName}</p>
              </td>
              <td className="px-4 py-3 text-ink">{x.courseTitle}</td>
              <td className="px-4 py-3 whitespace-nowrap"><Link to={`/instructors/${x.instructorId}`} className="text-ink hover:text-accent">{x.instructorName}</Link></td>
              <td className="px-4 py-3 font-mono text-[12px]">{formatVND(x.price)}</td>
              <td className="px-4 py-3 font-mono text-[12px] text-ink-3">{x.fee ? `−${formatVND(x.fee)}` : '—'}</td>
              <td className="px-4 py-3 font-mono text-[12px] text-ink-3 whitespace-nowrap">{formatVND(x.platformShare)} ({x.commissionRate}%)</td>
              <td className="px-4 py-3 font-mono text-[13px] font-semibold text-ink">{formatVND(x.earning)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PayoutList({ status, onPay, onCancel }) {
  const [open, setOpen] = useState(null);
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['admin-payouts', status],
    queryFn: () => api.get('/api/admin/payouts', { params: { status } }).then((r) => r.data.payouts),
    ...LIVE,
  });
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-[13px] min-w-[860px]">
        <thead>
          <tr className="border-b border-line bg-bg-2">
            {['Ngày tạo', 'Giảng viên', 'Số tiền', 'Gồm', 'Tài khoản', 'Ghi chú', 'Trạng thái', ''].map((h) => <th key={h} className={th}>{h}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {isLoading && <tr><td colSpan={8} className="px-4 py-6 text-center text-[12px] text-ink-3">Đang tải…</td></tr>}
          {isError && (
            <tr><td colSpan={8} className="px-4 py-6 text-center text-[13px] text-ink-2">
              Không tải được khoản chi trả. <Button size="sm" variant="ghost" className="ml-2" onClick={() => refetch()}>Thử lại</Button>
            </td></tr>
          )}
          {data?.length === 0 && (
            <tr><td colSpan={8} className="px-4 py-6 text-center text-[12px] text-ink-3">{status === 'PENDING' ? 'Không có khoản nào chờ chuyển' : 'Chưa chuyển khoản nào'}</td></tr>
          )}
          {(data ?? []).map((p) => (
            <Fragment key={p.id}>
              <tr>
                <td className="px-4 py-3 font-mono text-[12px] text-ink-2">{fmtDate(p.createdAt)}</td>
                <td className="px-4 py-3 text-ink">{p.instructorName}</td>
                <td className="px-4 py-3 font-mono text-[13px] font-semibold">
                  {p.amount < 0 ? <span className="text-success">+{formatVND(-p.amount)}</span> : formatVND(p.amount)}
                  {p.amount < 0 && <p className="font-sans text-[12px] font-normal text-ink-3">giảng viên chuyển lại</p>}
                </td>
                <td className="px-4 py-3">
                  {p.itemCount > 0 ? (
                    <button type="button" onClick={() => setOpen(open === p.id ? null : p.id)} aria-expanded={open === p.id}
                      className="inline-flex items-center gap-1 min-h-6 text-[12px] text-ink-2 hover:text-accent whitespace-nowrap">
                      {p.itemCount} đơn <ChevronDown className={cn('w-3.5 h-3.5 transition-transform', open === p.id && 'rotate-180')} aria-hidden="true" />
                    </button>
                  ) : <span className="text-ink-3">—</span>}
                </td>
                <td className="px-4 py-3 text-[12px] text-ink-3 max-w-[220px] truncate" title={p.bank}>{p.bank}</td>
                <td className="px-4 py-3 text-[12px] text-ink-3 max-w-[160px] truncate">{p.note || '—'}</td>
                <td className="px-4 py-3">
                  <PayoutBadge status={p.status} />
                  {p.bankRef && <p className="font-mono text-[12px] text-ink-3 mt-0.5">{p.bankRef} · {fmtDate(p.paidAt)}</p>}
                </td>
                <td className="px-4 py-3">
                  {p.status === 'PENDING' && (
                    <div className="flex items-center gap-1 justify-end">
                      <Button size="sm" onClick={() => onPay(p)}><Check className="w-3.5 h-3.5" /> Đã chuyển</Button>
                      <button onClick={() => onCancel(p)} aria-label={`Hủy khoản chi trả cho ${p.instructorName}`}
                        className="p-1.5 rounded text-ink-3 hover:text-danger hover:bg-danger/10" title="Hủy"><Trash2 className="w-3.5 h-3.5" /></button>
                    </div>
                  )}
                </td>
              </tr>
              {open === p.id && <tr><td colSpan={8} className="px-4 py-3 bg-bg-2"><PayoutItems payout={p} /></td></tr>}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PayoutItems({ payout }) {
  const { data, isLoading, isLoadingError: isError } = useSales({ payoutId: payout.id });
  if (isLoading) return <p className="text-[12px] text-ink-3">Đang tải…</p>;
  if (isError) return <p className="text-[12px] text-ink-2">Không tải được các đơn trong khoản này.</p>;
  const diff = data.reduce((t, x) => t + x.earning, 0) - payout.amount;
  return (
    <ul className="space-y-1.5 text-[13px]">
      {data.map((x) => (
        <li key={x.id} className="flex justify-between gap-4">
          <span className="text-ink-2">
            <span className="font-mono text-[12px] text-ink-3">{x.orderCode}</span> · {x.courseTitle} · {x.buyerName}
            {x.orderStatus === 'CANCELLED' && <span className="text-danger"> · đơn đã hủy</span>}
          </span>
          <span className="font-mono shrink-0">{formatVND(x.earning)}</span>
        </li>
      ))}
      {diff > 0 && <li className="flex justify-between gap-4 text-warn"><span>Khấu trừ khoản đã trả trước đó</span><span className="font-mono">−{formatVND(diff)}</span></li>}
    </ul>
  );
}

function Modal({ title, onClose, children, wide }) {
  const titleId = useId();
  return (
    <Dialog onClose={onClose} aria-labelledby={titleId} className={wide ? 'max-w-[600px]' : 'max-w-md'}>
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-line">
          <h2 id={titleId} className="font-display font-semibold text-[16px] text-ink">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Đóng" className="p-1.5 rounded hover:bg-bg-2 text-ink-3"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-3">{children}</div>
    </Dialog>
  );
}

function CreatePayoutModal({ instructor, onClose, onDone }) {
  const qc = useQueryClient();
  const { data: sales, isLoading, isLoadingError: isError, refetch } = useSales({ unpaid: 1, instructorId: instructor.id });
  const [skipped, setSkipped] = useState(() => new Set()); // mặc định trả hết; admin bỏ chọn đơn muốn để lại
  const [note, setNote] = useState('');
  const chosen = (sales ?? []).filter((x) => !skipped.has(x.id));
  const amount = chosen.reduce((t, x) => t + x.earning, 0) - instructor.debt;
  const toggle = (id) => setSkipped((old) => { const next = new Set(old); if (!next.delete(id)) next.add(id); return next; });
  const m = useMutation({
    mutationFn: () => api.post('/api/admin/payouts', {
      instructorId: instructor.id, itemIds: chosen.map((x) => x.id), expectedAmount: amount, note,
    }),
    onSuccess: () => { toast.success('Đã tạo khoản chi trả. Chuyển khoản xong thì bấm "Đã chuyển"'); onDone(); },
    onError: (err) => { toast.error(apiMessage(err, 'Chưa tạo được khoản chi trả. Thử lại sau giây lát.')); invalidate(qc); },
  });
  return (
    <Modal title={`Chi trả cho ${instructor.name}`} onClose={onClose} wide>
      <p className="text-[13px] text-ink-2">Chuyển vào: <b className="text-ink">{instructor.bank}</b></p>
      {isLoading && <p className="text-[13px] text-ink-3">Đang tải các đơn…</p>}
      {isError && <p className="text-[13px] text-ink-2">Không tải được các đơn. <Button size="sm" variant="ghost" onClick={() => refetch()}>Thử lại</Button></p>}
      {sales?.length > 0 && (
        <div className="border border-edge rounded-lg divide-y divide-line max-h-[320px] overflow-y-auto">
          {sales.map((x) => (
            <label key={x.id} className="flex items-start gap-3 px-4 py-2.5 text-[13px] cursor-pointer hover:bg-bg-2">
              <input type="checkbox" checked={!skipped.has(x.id)} onChange={() => toggle(x.id)} className="mt-1 accent-accent" />
              <span className="flex-1 min-w-0">
                <span className="block text-ink">{x.courseTitle}</span>
                <span className="block text-[12px] text-ink-3"><span className="font-mono">{x.orderCode}</span> · {x.buyerName} · {fmtDate(x.paidAt)}</span>
              </span>
              <span className="font-mono font-semibold shrink-0">{formatVND(x.earning)}</span>
            </label>
          ))}
        </div>
      )}
      {instructor.debt > 0 && (
        <p className="flex justify-between gap-4 text-[13px] text-warn"><span>Khấu trừ khoản đã trả trước đó</span><span className="font-mono">−{formatVND(instructor.debt)}</span></p>
      )}
      <p className="flex justify-between gap-4 text-[14px] font-semibold text-ink">
        <span>Cần chuyển ({chosen.length} đơn)</span><span className="font-mono">{formatVND(Math.max(0, amount))}</span>
      </p>
      <input aria-label="Ghi chú khoản chi trả" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ghi chú (vd: Doanh thu tháng 12/2026)" maxLength={500} className={inputCls} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
        <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending || !chosen.length || amount <= 0}>Tạo khoản chi trả</Button>
      </div>
    </Modal>
  );
}

function MarkPaidModal({ payout, onClose, onDone }) {
  const [bankRef, setBankRef] = useState('');
  const m = useMutation({
    mutationFn: () => api.put(`/api/admin/payouts/${payout.id}/paid`, { bankRef }),
    onSuccess: () => { toast.success('Đã ghi nhận chi trả và thông báo cho giảng viên'); onDone(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa ghi nhận được chi trả. Thử lại sau giây lát.')),
  });
  return (
    <Modal title="Xác nhận đã chuyển khoản" onClose={onClose}>
      <p className="text-[13px] text-ink"><b>{formatVND(payout.amount)}</b> → {payout.instructorName}</p>
      <p className="text-[12px] text-ink-3">{payout.bank}</p>
      <input aria-label="Mã giao dịch ngân hàng" value={bankRef} onChange={(e) => setBankRef(e.target.value)} placeholder="Mã giao dịch ngân hàng (vd: FT26300123456)" maxLength={100} className={inputCls} autoFocus />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
        <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending || !bankRef.trim()}>Đánh dấu đã chuyển</Button>
      </div>
    </Modal>
  );
}

/** Đơn bị hủy sau khi đã chi trả → giảng viên nợ lại. Khi họ chuyển trả, ghi nhận để không trừ vào lần chi sau. */
function RecoverDebtModal({ instructor, onClose, onDone }) {
  const [amount, setAmount] = useState(String(instructor.debt));
  const [bankRef, setBankRef] = useState('');
  const value = Math.round(Number(amount));
  const valid = Number.isFinite(value) && value > 0 && value <= instructor.debt && bankRef.trim();
  const m = useMutation({
    mutationFn: () => api.post('/api/admin/payouts/recover', { instructorId: instructor.id, amount: value, bankRef }),
    onSuccess: () => { toast.success(`Đã ghi nhận ${formatVND(value)} ${instructor.name} chuyển lại`); onDone(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa ghi nhận được. Thử lại sau giây lát.')),
  });
  return (
    <Modal title="Ghi nhận giảng viên chuyển lại tiền" onClose={onClose}>
      <p className="text-[13px] text-ink-2">
        {instructor.name} đang nợ <b className="text-ink">{formatVND(instructor.debt)}</b> vì có đơn bị hủy sau khi đã chi trả.
        Chỉ ghi nhận khi tiền đã về tài khoản nền tảng; nếu không, khoản nợ sẽ tự trừ vào lần chi trả sau.
      </p>
      <input aria-label="Số tiền đã nhận lại" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))} className={inputCls} />
      <input aria-label="Mã giao dịch ngân hàng" value={bankRef} onChange={(e) => setBankRef(e.target.value)} placeholder="Mã giao dịch ngân hàng" maxLength={100} className={inputCls} />
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
        <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending || !valid}>Ghi nhận đã thu</Button>
      </div>
    </Modal>
  );
}

function CommissionModal({ instructor, defaultRate, onClose, onDone }) {
  const [rate, setRate] = useState(instructor.customRate ? String(instructor.commissionRate) : '');
  const m = useMutation({
    mutationFn: () => api.put(`/api/admin/users/${instructor.id}/commission`, { rate: rate === '' ? null : Number(rate) }),
    onSuccess: () => { toast.success('Đã cập nhật — chỉ áp dụng cho đơn bán từ bây giờ'); onDone(); },
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được tỷ lệ hoa hồng. Thử lại sau giây lát.')),
  });
  return (
    <Modal title="Tỷ lệ hoa hồng riêng" onClose={onClose}>
      <p className="text-[13px] text-ink"><b>{instructor.name}</b></p>
      <input aria-label="Tỷ lệ hoa hồng (%)" type="number" min="0" max="100" step="0.5" value={rate} onChange={(e) => setRate(e.target.value)}
        placeholder={`Để trống = mặc định ${defaultRate}%`} className={inputCls} />
      <p className="text-[12px] text-ink-3">% nền tảng giữ lại. Đơn đã bán giữ nguyên tỷ lệ cũ.</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onClose}>Hủy</Button>
        <Button size="sm" onClick={() => m.mutate()} disabled={m.isPending}>Lưu tỷ lệ</Button>
      </div>
    </Modal>
  );
}

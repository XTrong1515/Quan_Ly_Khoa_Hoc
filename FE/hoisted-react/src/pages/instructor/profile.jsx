import { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { api, apiMessage } from '@/lib/api';

const inputCls = 'field';
const labelCls = 'field-label';

/** Hồ sơ giảng viên: thông tin hiển thị trên trang khóa học + tài khoản nhận doanh thu. */
export default function InstructorProfilePage() {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['instructor-profile'],
    queryFn: () => api.get('/api/instructor/profile').then((r) => r.data),
  });
  const [form, setForm] = useState(null);
  useEffect(() => { if (data && !form) setForm({ ...data.profile }); }, [data, form]);

  const save = useMutation({
    mutationFn: () => api.put('/api/instructor/profile', form),
    onSuccess: () => {
      toast.success('Đã lưu hồ sơ');
      qc.invalidateQueries({ queryKey: ['instructor-profile'] });
      qc.invalidateQueries({ queryKey: ['instructor-revenue'] });
    },
    onError: (err) => toast.error(apiMessage(err, 'Chưa lưu được hồ sơ. Thử lại sau giây lát.')),
  });

  const field = (key) => ({ value: form?.[key] ?? '', onChange: (e) => setForm((f) => ({ ...f, [key]: e.target.value })) });

  return (
    <div className="p-5 sm:p-8 max-w-3xl">
      <h1 className="display text-[32px] mb-6">Hồ sơ giảng viên</h1>

      {!form ? <p className="font-mono text-[12px] text-ink-3">Đang tải…</p> : (
        <form onSubmit={(e) => { e.preventDefault(); save.mutate(); }} className="space-y-6">
          <section className="card p-5 space-y-4">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Hiển thị trên trang khóa học</p>
            <div>
              <label htmlFor="ins-name" className={labelCls}>Họ tên</label>
              <input id="ins-name" value={form.name ?? ''} disabled className={`${inputCls} opacity-60`} />
            </div>
            <div>
              <label htmlFor="ins-headline" className={labelCls}>Chức danh / giới thiệu ngắn</label>
              <input id="ins-headline" {...field('headline')} maxLength={255} placeholder="vd: Senior Frontend Engineer · 8 năm kinh nghiệm" className={inputCls} />
            </div>
            <div>
              <label htmlFor="ins-bio" className={labelCls}>Giới thiệu</label>
              <textarea id="ins-bio" {...field('bio')} rows={5} maxLength={3000} className={`${inputCls} resize-y`} />
            </div>
          </section>

          <section className="card p-5 space-y-4">
            <p className="font-mono text-[11px] text-ink-3 uppercase tracking-[0.08em]">Tài khoản nhận tiền</p>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ins-bank" className={labelCls}>Ngân hàng</label>
                <select id="ins-bank" {...field('bankName')} className={inputCls}>
                  <option value="">Chọn ngân hàng</option>
                  {data?.banks.map((b) => <option key={b} value={b}>{b}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="ins-account" className={labelCls}>Số tài khoản</label>
                <input id="ins-account" {...field('bankAccountNumber')} inputMode="numeric" maxLength={24} placeholder="0123456789" className={`${inputCls} font-mono`} />
              </div>
            </div>
            <div>
              <label htmlFor="ins-holder" className={labelCls}>Chủ tài khoản (không dấu)</label>
              <input id="ins-holder" {...field('bankAccountName')} maxLength={100} placeholder="NGUYEN VAN A" className={`${inputCls} uppercase`} />
            </div>
            <p className="text-[13px] leading-relaxed text-ink-2">
              {data?.directPayment
                ? 'Học viên chuyển học phí thẳng vào tài khoản này và bạn nhận trọn giá bán, nên hãy kiểm tra kỹ số tài khoản. Học viên đang thanh toán sẽ thấy tên và số tài khoản của bạn. Để trống cả ba ô nếu muốn thu qua nền tảng (có phí cổng và hoa hồng).'
                : 'LearningJS chuyển khoản định kỳ phần doanh thu của bạn vào tài khoản này.'}
            </p>
          </section>

          <div className="flex justify-end">
            <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Đang lưu…' : 'Lưu hồ sơ'}</Button>
          </div>
        </form>
      )}
    </div>
  );
}

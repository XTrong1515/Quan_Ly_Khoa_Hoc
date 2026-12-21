import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, BadgeCheck, Copy, Printer, ShieldAlert } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { formatHours } from '@/lib/format';
import { Seo } from '@/components/seo.jsx';
import { Button } from '@/components/ui/button.jsx';

const formatDay = (v) => new Date(v).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });

/**
 * Trang chứng nhận hoàn thành — công khai để người nhận (nhà tuyển dụng…) tự kiểm tra bằng mã.
 * Không index (có tên người thật). In / lưu PDF bằng hộp thoại in của trình duyệt: chỉ in tấm chứng nhận.
 */
export default function CertificatePage() {
  const { code } = useParams();
  const [copied, setCopied] = useState(false);
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['certificate', code],
    queryFn: () => api.get(`/api/certificates/${encodeURIComponent(code)}`).then((r) => r.data.certificate),
    retry: (count, err) => err?.response?.status !== 404 && count < 2,
  });

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      toast.success('Đã sao chép liên kết xác minh');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast.error('Không sao chép được — hãy sao chép địa chỉ trên thanh trình duyệt.');
    }
  };

  const notFound = isError && error?.response?.status === 404;

  return (
    <div className="min-h-dvh bg-bg-1 print:bg-white flex flex-col">
      {/* Chỉ trang này: in khổ A4 ngang, không lề — tấm chứng nhận chiếm đúng một trang */}
      <style>{'@media print { @page { size: A4 landscape; margin: 0; } }'}</style>
      <Seo title={data?.valid ? `Chứng nhận: ${data.courseTitle}` : 'Xác minh chứng nhận'} description="Xác minh chứng nhận hoàn thành khóa học trên LearningJS." />
      <header className="print:hidden flex items-center justify-between gap-3 px-5 sm:px-8 py-4 border-b border-line bg-bg">
        <Link to="/" className="font-display font-semibold text-[17px] text-ink">Learning<span className="text-accent">JS</span></Link>
        {data?.valid && (
          <div className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={copyLink} aria-label="Sao chép liên kết xác minh">
              <Copy className="w-3.5 h-3.5" aria-hidden="true" /> <span className="hidden sm:inline">{copied ? 'Đã sao chép' : 'Sao chép liên kết'}</span>
            </Button>
            <Button size="sm" onClick={() => window.print()} aria-label="In hoặc lưu PDF">
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> <span className="hidden sm:inline">In / lưu PDF</span>
            </Button>
          </div>
        )}
      </header>

      <main className="flex-1 grid place-items-center px-4 py-10 print:p-0">
        {isLoading && <p className="font-mono text-[12px] text-ink-3">Đang kiểm tra chứng nhận…</p>}

        {notFound && (
          <Notice icon={ShieldAlert} title="Không tìm thấy chứng nhận"
            text={`Không có chứng nhận nào với mã "${code}". Kiểm tra lại mã (10 ký tự, có thể có dấu gạch giữa).`} />
        )}
        {isError && !notFound && (
          <div className="text-center">
            <p className="text-sm text-ink-2 mb-3">Không tải được chứng nhận. Kiểm tra kết nối rồi thử lại.</p>
            <button type="button" onClick={() => refetch()} className="text-sm text-accent font-semibold hover:underline">Thử lại</button>
          </div>
        )}

        {data && !data.valid && (
          <Notice icon={ShieldAlert} title="Chứng nhận đã bị thu hồi"
            text={`Chứng nhận ${data.displayCode} cho khóa "${data.courseTitle}" không còn hiệu lực vì người học không còn quyền truy cập khóa học (đơn hàng bị hủy hoặc hoàn tiền).`} />
        )}

        {data?.valid && (
          <article aria-label="Chứng nhận hoàn thành khóa học"
            className="w-full max-w-[960px] sm:aspect-[1.414/1] bg-bg border border-edge rounded-lg shadow-lg p-3 sm:p-4
              print:shadow-none print:rounded-none print:border-0 print:max-w-none print:aspect-auto print:h-[100vh] print:bg-white print:text-black">
            <div className="h-full min-h-[460px] sm:min-h-0 border-2 border-accent/40 print:border-black/40 rounded-md p-6 sm:p-12 flex flex-col gap-6 sm:gap-0">
              <div className="flex items-start justify-between gap-4">
                <p className="font-display font-semibold text-[15px] sm:text-[18px] text-ink print:text-black">Learning<span className="text-accent">JS</span></p>
                <p className="font-mono text-[10px] sm:text-[11px] text-ink-3 print:text-black/60 text-right">Mã xác minh<br /><span className="text-ink print:text-black text-[12px] sm:text-[13px] font-semibold">{data.displayCode}</span></p>
              </div>

              <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 sm:gap-3">
                <p className="font-mono text-[10px] sm:text-[12px] uppercase tracking-[0.2em] text-accent print:text-black/70">Chứng nhận hoàn thành</p>
                <p className="text-[13px] sm:text-[15px] text-ink-3 print:text-black/60">Chứng nhận rằng</p>
                <h1 className="font-display font-semibold text-[26px] sm:text-[44px] leading-tight text-ink print:text-black">{data.learnerName}</h1>
                <p className="text-[13px] sm:text-[15px] text-ink-3 print:text-black/60">đã hoàn thành toàn bộ bài học của khóa</p>
                <h2 className="font-display font-semibold text-[17px] sm:text-[26px] leading-snug text-ink print:text-black max-w-[720px]">{data.courseTitle}</h2>
              </div>

              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-4 gap-y-3 pt-5 border-t border-line print:border-black/20 text-[12px] sm:text-[13px]">
                <Field label="Giảng viên" value={data.instructorName} />
                <Field label="Ngày hoàn thành" value={data.completedAt ? formatDay(data.completedAt) : '—'} />
                <Field label="Số bài học" value={data.totalLessons ? `${data.totalLessons} bài` : '—'} />
                <Field label="Thời lượng" value={formatHours(data.totalMinutes / 60)} />
              </dl>
            </div>
          </article>
        )}

        {data?.valid && (
          <div className="print:hidden mt-6 max-w-[960px] w-full flex flex-wrap items-center justify-between gap-3 text-[13px] text-ink-3">
            <p className="flex items-center gap-1.5"><BadgeCheck className="w-4 h-4 text-success" aria-hidden="true" /> Chứng nhận hợp lệ — do LearningJS cấp khi học viên hoàn thành mọi bài học của khóa.</p>
            {data.courseSlug && (
              <Link to={`/courses/${data.courseSlug}`} className="flex items-center gap-1 text-accent font-semibold hover:underline">
                Xem khóa học <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
        )}
      </main>
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div>
      <dt className="font-mono text-[10px] sm:text-[11px] uppercase tracking-[0.08em] text-ink-3 print:text-black/60">{label}</dt>
      <dd className="mt-0.5 font-semibold text-ink print:text-black">{value}</dd>
    </div>
  );
}

function Notice({ icon: Icon, title, text }) {
  return (
    <div className="max-w-md text-center card p-8">
      <Icon className="w-6 h-6 mx-auto text-danger mb-3" aria-hidden="true" />
      <h1 className="font-display font-semibold text-[18px] text-ink mb-2">{title}</h1>
      <p className="text-[14px] text-ink-2 leading-relaxed">{text}</p>
      <Link to="/" className="inline-block mt-5 text-[13px] text-accent font-semibold hover:underline">Về trang chủ</Link>
    </div>
  );
}

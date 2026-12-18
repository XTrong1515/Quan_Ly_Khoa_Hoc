import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { GraduationCap, Wallet, Sparkles, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button.jsx';
import { Seo } from '@/components/seo.jsx';
import { api, setToken } from '@/lib/api';
import { LIVE } from '@/lib/live';
import { useAuth } from '@/store/auth';
import { ApplicationForm } from '@/components/application-form.jsx';
import { QueryError } from '@/components/ui/query-error.jsx';

const BENEFITS = [
  { icon: GraduationCap, title: 'Công cụ soạn khóa học', text: 'Video bảo mật, tài liệu PDF, quiz và bài tập code chấm tự động.' },
  { icon: Sparkles, title: 'Trợ lý AI cho giảng viên', text: 'AI soạn nháp nội dung bài học và câu hỏi trắc nghiệm — bạn duyệt trước khi đăng.' },
  { icon: Wallet, title: 'Chia sẻ doanh thu', text: 'Theo dõi doanh thu từng khóa; quản trị viên đối soát và chuyển khoản vào tài khoản ngân hàng bạn khai báo.' },
];

export default function BecomeInstructorPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { role, user, refreshToken } = useAuth();
  const [switching, setSwitching] = useState(false);
  const { data, isLoading, isLoadingError: isError, refetch } = useQuery({
    queryKey: ['my-instructor-application'],
    queryFn: () => api.get('/api/instructor-applications/me').then((r) => r.data),
    enabled: role !== 'guest',
    ...LIVE,
  });
  const application = data?.application;
  // Vai trò THẬT do máy chủ trả: vai trò lưu ở trình duyệt có thể đã cũ (vừa được duyệt, admin vừa đổi quyền)
  const serverRole = data?.role;
  const staff = serverRole === 'INSTRUCTOR' || serverRole === 'ADMIN';

  // Quyền vừa đổi: xin access token mới rồi cập nhật vai trò theo máy chủ — không bắt đăng nhập lại
  const enterInstructorArea = async () => {
    setSwitching(true);
    try {
      const { data: t } = await api.post('/api/auth/refresh', { refreshToken });
      setToken(t.accessToken);
      useAuth.setState({ token: t.accessToken, role: serverRole.toLowerCase(), user: { ...user, role: serverRole } });
      navigate(serverRole === 'ADMIN' ? '/admin/courses' : '/instructor');
    } catch {
      toast.error('Phiên đăng nhập đã cũ. Đăng nhập lại để vào khu vực giảng viên.');
    } finally { setSwitching(false); }
  };

  let body;
  if (role === 'guest') {
    body = (
      <div className="card p-6 text-center">
        <p className="text-[14px] text-ink-2 mb-4">Đăng nhập để gửi đơn đăng ký làm giảng viên.</p>
        <div className="flex justify-center gap-2">
          <Link to="/login"><Button>Đăng nhập</Button></Link>
          <Link to="/register"><Button variant="ghost">Tạo tài khoản</Button></Link>
        </div>
      </div>
    );
  } else if (isLoading) {
    body = <p className="text-[12px] text-ink-3">Đang tải trạng thái đơn…</p>;
  } else if (isError) {
    body = <QueryError message="Không tải được trạng thái đơn đăng ký." onRetry={refetch} />;
  } else if (staff) {
    // Trình duyệt còn giữ vai trò cũ → làm mới token trước khi vào, nếu không trang quản lý chặn lại
    const fresh = role === serverRole.toLowerCase();
    const area = serverRole === 'ADMIN' ? '/admin/courses' : '/instructor';
    body = (
      <div className="card p-6 flex flex-wrap items-center gap-3">
        <CheckCircle2 className="w-5 h-5 text-success shrink-0" />
        <p className="flex-1 text-[14px] text-ink">
          {application?.status === 'APPROVED' && !fresh
            ? 'Đơn của bạn đã được duyệt — chào mừng giảng viên mới!'
            : 'Tài khoản của bạn đã có quyền giảng viên.'}
        </p>
        {fresh
          ? <Link to={area}><Button>Vào khu vực quản lý</Button></Link>
          : <Button onClick={enterInstructorArea} disabled={switching}>{switching ? 'Đang chuyển…' : 'Vào khu vực quản lý'}</Button>}
      </div>
    );
  } else if (!data?.canApply && application?.status === 'PENDING') {
    body = (
      <div className="card p-6 flex items-start gap-3">
        <Clock className="w-5 h-5 text-accent shrink-0 mt-0.5" />
        <div>
          <p className="text-[14px] text-ink font-medium">Đơn đang chờ duyệt</p>
          <p className="text-[13px] text-ink-3 mt-1">Gửi lúc {new Date(application.createdAt).toLocaleString('vi-VN')} · {application.expertise}</p>
          {application.cvName && <p className="text-[13px] text-ink-3 mt-1">Đã kèm CV: {application.cvName}</p>}
          <p className="text-[13px] text-ink-3 mt-1">Bạn sẽ nhận thông báo khi có kết quả.</p>
        </div>
      </div>
    );
  } else {
    body = (
      <div className="space-y-4">
        {application?.status === 'APPROVED' && (
          <p className="px-4 py-3 rounded-sm border border-edge bg-bg-1 text-[13px] text-ink-2">
            Tài khoản của bạn hiện không còn quyền giảng viên. Muốn dạy lại, hãy gửi đơn mới bên dưới.
          </p>
        )}
        {application?.status === 'REJECTED' && (
          <div className="flex items-start gap-3 px-4 py-3 rounded-sm border border-danger bg-bg-1 text-danger font-medium shadow-sm text-[13px]">
            <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <p><b>Đơn trước chưa được duyệt.</b> Lý do: {application.adminNote || 'không ghi lý do'} — thông tin cũ đã điền sẵn bên dưới, bổ sung rồi gửi lại.</p>
          </div>
        )}
        <ApplicationForm key={application?.id} previous={application} onSubmitted={() => qc.invalidateQueries({ queryKey: ['my-instructor-application'] })} />
      </div>
    );
  }

  return (
    <>
      <Seo title="Trở thành giảng viên — LearningJS" description="Chia sẻ kiến thức JavaScript, xây khóa học và nhận doanh thu cùng LearningJS." />
      <div className="max-w-[880px] mx-auto px-5 sm:px-8 py-10">
        <h1 className="display text-[30px] sm:text-[36px] leading-tight mb-3">Dạy JavaScript cùng LearningJS</h1>
        <p className="text-ink-2 text-[15px] mb-8 max-w-[620px]">Chia sẻ kinh nghiệm thực chiến, xây khóa học của riêng bạn và nhận phần doanh thu từ mỗi lượt mua.</p>

        <div className="grid sm:grid-cols-3 gap-4 mb-10">
          {BENEFITS.map(({ icon: Icon, title, text }) => (
            <div key={title} className="card p-5">
              <Icon className="w-5 h-5 text-accent mb-3" />
              <p className="font-display font-semibold text-[15px] text-ink mb-1">{title}</p>
              <p className="text-[13px] text-ink-3 leading-relaxed">{text}</p>
            </div>
          ))}
        </div>

        {body}
      </div>
    </>
  );
}

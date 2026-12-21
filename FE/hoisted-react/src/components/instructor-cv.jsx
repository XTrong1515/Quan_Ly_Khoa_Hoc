import { Award, Briefcase, ExternalLink, GraduationCap, Sparkles } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatMonth, LINKS, skillLevelLabel } from '@/lib/instructor-cv';

function Block({ icon: Icon, title, children }) {
  return (
    <section>
      <h3 className="mb-2 flex items-center gap-2 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-3">
        <Icon className="h-4 w-4" aria-hidden="true" /> {title}
      </h3>
      {children}
    </section>
  );
}

/**
 * Hiển thị CV có cấu trúc: trang duyệt đơn của admin, bước "Xem lại" khi nộp đơn, trang giảng viên công khai.
 * `cv` có thể là CV đầy đủ (đơn) hoặc phần công khai (users.public_profile — không có SĐT, năm sinh, nơi ở).
 */
export function InstructorCv({ cv, className }) {
  if (!cv) return null;
  const links = LINKS.filter(([k]) => cv.links?.[k]);
  return (
    <div className={cn('grid gap-5', className)}>
      {cv.experience?.length > 0 && (
        <Block icon={Briefcase} title="Kinh nghiệm làm việc">
          <ol className="space-y-3 border-l border-line pl-4">
            {cv.experience.map((e, i) => (
              <li key={i}>
                <p className="text-[14px] font-medium text-ink">{e.position} · <span className="text-ink-2">{e.company}</span></p>
                <p className="font-mono text-[12px] text-ink-3">{formatMonth(e.from)} – {e.to ? formatMonth(e.to) : 'nay'}</p>
                {e.description && <p className="mt-1 whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{e.description}</p>}
              </li>
            ))}
          </ol>
        </Block>
      )}
      {cv.education?.length > 0 && (
        <Block icon={GraduationCap} title="Học vấn">
          <ul className="space-y-2">
            {cv.education.map((e, i) => (
              <li key={i} className="text-[14px] text-ink">
                <span className="font-medium">{e.school}</span>
                {(e.degree || e.major) && <span className="text-ink-2"> · {[e.degree, e.major].filter(Boolean).join(', ')}</span>}
                {(e.from || e.to) && <span className="ml-2 font-mono text-[12px] text-ink-3">{e.from ?? '?'} – {e.to ?? 'nay'}</span>}
              </li>
            ))}
          </ul>
        </Block>
      )}
      {cv.skills?.length > 0 && (
        <Block icon={Sparkles} title="Kỹ năng">
          <ul className="flex flex-wrap gap-1.5">
            {cv.skills.map((s) => (
              <li key={s.name} className="rounded-sm border border-edge px-2 py-0.5 text-[13px] text-ink">
                {s.name} <span className="text-[11px] text-ink-3">· {skillLevelLabel(s.level)}</span>
              </li>
            ))}
          </ul>
        </Block>
      )}
      {cv.certificates?.length > 0 && (
        <Block icon={Award} title="Chứng chỉ">
          <ul className="space-y-1.5">
            {cv.certificates.map((c, i) => (
              <li key={i} className="text-[14px] text-ink">
                {c.url
                  ? <a href={c.url} target="_blank" rel="noopener noreferrer nofollow" className="font-medium text-accent hover:underline">{c.name}</a>
                  : <span className="font-medium">{c.name}</span>}
                {(c.issuer || c.year) && <span className="text-ink-2"> · {[c.issuer, c.year].filter(Boolean).join(', ')}</span>}
              </li>
            ))}
          </ul>
        </Block>
      )}
      {cv.teaching && (
        <Block icon={GraduationCap} title="Kinh nghiệm giảng dạy">
          <p className="whitespace-pre-line text-[13px] leading-relaxed text-ink-2">{cv.teaching}</p>
        </Block>
      )}
      {links.length > 0 && (
        <ul className="flex flex-wrap gap-x-4 gap-y-1">
          {links.map(([k, label]) => (
            <li key={k}>
              <a href={cv.links[k]} target="_blank" rel="noopener noreferrer nofollow" className="inline-flex items-center gap-1 text-[13px] text-accent hover:underline">
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> {label}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

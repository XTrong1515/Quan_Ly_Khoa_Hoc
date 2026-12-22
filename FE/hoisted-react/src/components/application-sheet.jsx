import { useState } from 'react';
import { Award, BookOpen, Briefcase, Calendar, ExternalLink, GraduationCap, Link2, Mail, MapPin, Phone, Presentation, Sparkles, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatDuration, formatMonth, LINKS, SKILL_LEVELS, skillLevelLabel } from '@/lib/instructor-cv';

const initials = (name) => {
  const words = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  return ((words.length > 1 ? words[0][0] : '') + (words.at(-1)?.[0] ?? '?')).toUpperCase();
};

function Section({ icon: Icon, title, children }) {
  return (
    <section>
      <h4 className="mb-3 flex items-center gap-2 border-b border-edge pb-2 text-[14px] font-semibold text-ink break-after-avoid">
        <Icon className="h-4 w-4 shrink-0 text-accent" aria-hidden="true" /> {title}
      </h4>
      {children}
    </section>
  );
}

function Portrait({ name, avatar }) {
  const [broken, setBroken] = useState(false);
  const box = 'h-[72px] w-[72px] shrink-0 rounded-lg border border-white/15 sm:h-[88px] sm:w-[88px]';
  return avatar && !broken
    ? <img src={avatar} alt="" width="88" height="88" onError={() => setBroken(true)} className={cn(box, 'object-cover')} />
    : <span aria-hidden="true" className={cn(box, 'grid place-items-center bg-white/10 font-mono text-[26px] font-semibold text-white')}>{initials(name)}</span>;
}

/** Mức độ kỹ năng: 3 vạch + chữ (không chỉ dựa vào màu). */
function SkillRow({ skill }) {
  const rank = SKILL_LEVELS.findIndex(([k]) => k === skill.level) + 1;
  return (
    <li className="break-inside-avoid">
      <p className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{skill.name}</span>
        <span className="shrink-0 text-[12px] text-ink-3">{skillLevelLabel(skill.level)}</span>
      </p>
      <span className="mt-1 grid grid-cols-3 gap-1" aria-hidden="true">
        {SKILL_LEVELS.map(([k], i) => <span key={k} className={cn('h-1 rounded-full', i < rank ? 'bg-accent' : 'bg-edge')} />)}
      </span>
    </li>
  );
}

const Outside = ({ href, children }) => (
  <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent hover:underline [overflow-wrap:anywhere]">{children}</a>
);
const shortUrl = (url) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

/**
 * Đơn ứng tuyển giảng viên trình bày như một bản CV: popup của người nộp, popup duyệt của admin, bước xem lại trước khi gửi.
 * application: dạng API trả về ({ headline, expertise, bio, courseIdea, portfolioUrl, profile, createdAt?, id? }).
 * Đơn cũ không có `profile` (trước khi có CV có cấu trúc) vẫn hiện được phần giới thiệu.
 */
export function ApplicationSheet({ application: a, name, email, avatar, className }) {
  const cv = a.profile ?? {};
  const fullName = cv.fullName || name || 'Chưa có tên';
  const contacts = [
    [Phone, 'Điện thoại', cv.phone],
    [Mail, 'Email', email],
    [MapPin, 'Nơi ở', cv.location],
    [Calendar, 'Năm sinh', cv.birthYear],
  ].filter(([, , value]) => value);
  const links = LINKS.filter(([k]) => cv.links?.[k]).map(([k, label]) => [label, cv.links[k]]);
  if (a.portfolioUrl && !links.some(([, url]) => url === a.portfolioUrl)) links.push(['Portfolio', a.portfolioUrl]);
  const topics = String(a.expertise ?? '').split(/[,;·]/).map((t) => t.trim()).filter(Boolean);

  return (
    <article className={cn('overflow-hidden rounded-lg border border-edge bg-bg-1 text-ink print:rounded-none print:border-0 print:shadow-none', className)}>
      <header className="flex flex-col gap-4 bg-navy p-5 text-white sm:flex-row sm:items-center sm:gap-6 sm:p-7">
        <Portrait name={fullName} avatar={avatar} />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-[24px] font-semibold leading-tight [overflow-wrap:anywhere] sm:text-[28px]">{fullName}</h3>
          <p className="mt-1 text-[15px] leading-snug text-white/80 [overflow-wrap:anywhere]">{a.headline}</p>
          {topics.length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Chủ đề dạy được">
              {topics.map((t, i) => <li key={i} className="rounded border border-white/20 px-2 py-0.5 text-[12px] text-white/90 [overflow-wrap:anywhere]">{t}</li>)}
            </ul>
          )}
        </div>
      </header>

      <div className="grid sm:grid-cols-[minmax(0,5fr)_minmax(0,9fr)]">
        <div className="space-y-7 border-b border-edge bg-bg-2 p-5 sm:border-b-0 sm:border-r sm:px-6 sm:py-7">
          {contacts.length > 0 && (
            <Section icon={User} title="Liên hệ">
              <dl className="space-y-2.5">
                {contacts.map(([Icon, label, value]) => (
                  <div key={label} className="flex items-start gap-2.5">
                    <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-3" aria-hidden="true" />
                    <dt className="sr-only">{label}</dt>
                    <dd className="min-w-0 text-[13px] text-ink [overflow-wrap:anywhere]">{value}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
          {cv.skills?.length > 0 && (
            <Section icon={Sparkles} title="Kỹ năng">
              <ul className="space-y-3">{cv.skills.map((s) => <SkillRow key={s.name} skill={s} />)}</ul>
            </Section>
          )}
          {cv.certificates?.length > 0 && (
            <Section icon={Award} title="Chứng chỉ">
              <ul className="space-y-3">
                {cv.certificates.map((c, i) => (
                  <li key={i} className="break-inside-avoid text-[13px]">
                    <p className="font-medium text-ink [overflow-wrap:anywhere]">{c.name}</p>
                    {(c.issuer || c.year) && <p className="text-ink-3">{[c.issuer, c.year].filter(Boolean).join(', ')}</p>}
                    {c.url && <Outside href={c.url}>Xem chứng chỉ <ExternalLink className="inline h-3 w-3" aria-hidden="true" /></Outside>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {links.length > 0 && (
            <Section icon={Link2} title="Liên kết">
              <ul className="space-y-2.5">
                {links.map(([label, url]) => (
                  <li key={url} className="text-[13px]">
                    <p className="text-ink-3">{label}</p>
                    <Outside href={url}>{shortUrl(url)}</Outside>
                  </li>
                ))}
              </ul>
            </Section>
          )}
        </div>

        <div className="space-y-7 p-5 sm:p-7">
          {a.bio && (
            <Section icon={User} title="Giới thiệu">
              <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{a.bio}</p>
            </Section>
          )}
          {cv.experience?.length > 0 && (
            <Section icon={Briefcase} title="Kinh nghiệm làm việc">
              <ol className="ml-[5px] space-y-5 border-l border-edge">
                {cv.experience.map((e, i) => (
                  <li key={i} className="relative break-inside-avoid pl-5">
                    <span className={cn('absolute -left-[5.5px] top-[6px] h-2.5 w-2.5 rounded-full border-2 border-accent', e.to ? 'bg-bg-1' : 'bg-accent')} aria-hidden="true" />
                    <p className="text-[15px] font-semibold leading-snug text-ink [overflow-wrap:anywhere]">{e.position}</p>
                    <p className="text-[13px] text-ink-2 [overflow-wrap:anywhere]">{e.company}</p>
                    <p className="mt-0.5 font-mono text-[12px] text-ink-3">
                      {formatMonth(e.from)} – {e.to ? formatMonth(e.to) : 'nay'} · {formatDuration(e.from, e.to)}
                    </p>
                    {e.description && <p className="mt-1.5 whitespace-pre-line text-[13px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{e.description}</p>}
                  </li>
                ))}
              </ol>
            </Section>
          )}
          {cv.education?.length > 0 && (
            <Section icon={GraduationCap} title="Học vấn">
              <ul className="space-y-3">
                {cv.education.map((e, i) => (
                  <li key={i} className="flex break-inside-avoid flex-wrap items-baseline justify-between gap-x-4">
                    <div className="min-w-0">
                      <p className="text-[14px] font-semibold text-ink [overflow-wrap:anywhere]">{e.school}</p>
                      {(e.degree || e.major) && <p className="text-[13px] text-ink-2">{[e.degree, e.major].filter(Boolean).join(', ')}</p>}
                    </div>
                    {(e.from || e.to) && <p className="font-mono text-[12px] text-ink-3">{e.from ? `${e.from} – ${e.to ?? 'nay'}` : e.to}</p>}
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {cv.teaching && (
            <Section icon={Presentation} title="Kinh nghiệm giảng dạy">
              <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{cv.teaching}</p>
            </Section>
          )}
          {a.courseIdea && (
            <Section icon={BookOpen} title="Khóa học đầu tiên muốn dạy">
              <p className="whitespace-pre-line text-[14px] leading-relaxed text-ink-2 [overflow-wrap:anywhere]">{a.courseIdea}</p>
            </Section>
          )}
        </div>
      </div>

      {a.id && (
        <footer className="flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-edge px-5 py-3 text-[12px] text-ink-3 sm:px-7">
          <span>Hồ sơ ứng tuyển giảng viên LearningJS</span>
          <span className="font-mono">Đơn #{a.id} · gửi {new Date(a.createdAt).toLocaleDateString('vi-VN')}</span>
        </footer>
      )}
    </article>
  );
}

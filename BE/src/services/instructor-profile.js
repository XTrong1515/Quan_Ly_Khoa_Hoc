/*
 * Hồ sơ năng lực (CV có cấu trúc) trong đơn đăng ký giảng viên.
 * Lưu ở instructor_applications.profile (JSON). Khi đơn được duyệt, phần công khai (học vấn, kinh nghiệm, kỹ năng,
 * chứng chỉ, liên kết) chép sang users.public_profile để hiện trên trang giảng viên; SĐT, năm sinh, nơi ở thì không.
 * Luật kiểm tra khớp với FE lib/instructor-cv.js.
 */
const { z } = require('zod');

const MAX = { education: 5, experience: 10, skills: 20, certificates: 10 };
/** Tháng hiện tại "YYYY-MM" theo giờ Việt Nam — máy chủ có thể chạy UTC, đầu tháng sẽ báo nhầm "ở tương lai". */
const THIS_MONTH = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const THIS_YEAR = () => Number(THIS_MONTH().slice(0, 4));

const text = (min, max, label) => z.string({ invalid_type_error: `${label} không hợp lệ` }).trim()
  .min(min, min > 1 ? `${label}: tối thiểu ${min} ký tự` : `${label} không được để trống`)
  .max(max, `${label}: tối đa ${max} ký tự`);
const optText = (max, label) => z.string().trim().max(max, `${label}: tối đa ${max} ký tự`).optional().default('');
const url = (label) => z.string().trim().max(500, `${label}: tối đa 500 ký tự`)
  .refine((v) => !v || /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v), `${label} phải là link http(s)`).optional().default('');
const year = (label) => z.union([z.number().int(), z.null()]).optional().default(null)
  .refine((v) => v === null || (v >= 1950 && v <= THIS_YEAR() + 6), `${label} không hợp lệ`);
const month = (label) => z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, `${label}: chọn tháng / năm`);

const education = z.object({
  school: text(2, 150, 'Tên trường'),
  degree: optText(100, 'Bằng cấp'),
  major: optText(150, 'Chuyên ngành'),
  from: year('Năm bắt đầu'),
  to: year('Năm kết thúc'),
}).refine((e) => !e.from || !e.to || e.from <= e.to, 'Học vấn: năm kết thúc phải sau năm bắt đầu')
  .refine((e) => !e.from || e.from <= THIS_YEAR(), 'Học vấn: năm bắt đầu ở tương lai'); // năm tốt nghiệp dự kiến thì được

const experience = z.object({
  company: text(2, 150, 'Tên công ty / tổ chức'),
  position: text(2, 150, 'Vị trí'),
  from: month('Kinh nghiệm — thời gian bắt đầu'),
  to: month('Kinh nghiệm — thời gian kết thúc').nullable().optional().default(null), // null = hiện tại
  description: optText(1000, 'Mô tả công việc'),
}).refine((e) => !e.to || e.from <= e.to, 'Kinh nghiệm: thời gian kết thúc phải sau thời gian bắt đầu')
  .refine((e) => e.from <= THIS_MONTH(), 'Kinh nghiệm: thời gian bắt đầu ở tương lai')
  .refine((e) => !e.to || e.to <= THIS_MONTH(), 'Kinh nghiệm: thời gian kết thúc ở tương lai. Nếu còn đang làm, chọn "Đang làm ở đây"');

const skill = z.object({
  name: text(1, 50, 'Tên kỹ năng'),
  level: z.enum(['basic', 'good', 'expert'], { errorMap: () => ({ message: 'Mức độ kỹ năng không hợp lệ' }) }),
});

const certificate = z.object({
  name: text(2, 150, 'Tên chứng chỉ'),
  issuer: optText(150, 'Nơi cấp'),
  year: year('Năm cấp chứng chỉ'),
  url: url('Link xác minh chứng chỉ'),
}).refine((c) => !c.year || c.year <= THIS_YEAR(), 'Năm cấp chứng chỉ ở tương lai');

const jobKey = (e) => [e.company, e.position, e.from].join('|').toLowerCase();

const profileSchema = z.object({
  fullName: text(2, 100, 'Họ và tên'),
  phone: z.string().trim().transform((v) => v.replace(/[\s.-]/g, ''))
    .refine((v) => /^(0|\+84)\d{9,10}$/.test(v), 'Số điện thoại không hợp lệ (vd: 0912345678)'),
  birthYear: year('Năm sinh').refine((v) => v === null || v <= THIS_YEAR() - 15, 'Năm sinh không hợp lệ'),
  location: optText(100, 'Nơi ở'),
  education: z.array(education).max(MAX.education, `Học vấn: tối đa ${MAX.education} mục`).default([]),
  experience: z.array(experience).max(MAX.experience, `Kinh nghiệm: tối đa ${MAX.experience} mục`).default([]),
  skills: z.array(skill).min(1, 'Thêm ít nhất 1 kỹ năng').max(MAX.skills, `Tối đa ${MAX.skills} kỹ năng`),
  certificates: z.array(certificate).max(MAX.certificates, `Chứng chỉ: tối đa ${MAX.certificates} mục`).default([]),
  teaching: optText(2000, 'Kinh nghiệm giảng dạy'),
  links: z.object({
    github: url('Link GitHub'), linkedin: url('Link LinkedIn'), website: url('Link website'), video: url('Link video giới thiệu / dạy thử'),
  }).default({}),
}).refine((p) => p.education.length + p.experience.length > 0, 'Thêm ít nhất 1 mục học vấn hoặc kinh nghiệm làm việc')
  .refine((p) => p.experience.filter((e) => e.to === null).length <= 1, 'Chỉ chọn "Đang làm ở đây" cho một công việc. Các công việc khác cần tháng kết thúc')
  .refine((p) => new Set(p.experience.map(jobKey)).size === p.experience.length, 'Có công việc bị nhập trùng')
  .refine((p) => new Set(p.skills.map((s) => s.name.toLowerCase())).size === p.skills.length, 'Có kỹ năng bị trùng');

/** body.profile (object, hoặc chuỗi JSON khi gửi multipart) → { profile } | { error } */
function parseProfile(raw) {
  let value = raw;
  if (typeof raw === 'string') {
    try { value = JSON.parse(raw); } catch { return { error: 'Hồ sơ năng lực không hợp lệ' }; }
  }
  if (!value || typeof value !== 'object') return { error: 'Vui lòng điền hồ sơ năng lực (thông tin cá nhân, học vấn / kinh nghiệm, kỹ năng)' };
  const parsed = profileSchema.safeParse(value);
  if (!parsed.success) return { error: parsed.error.issues[0].message };
  // Kinh nghiệm mới nhất lên đầu, như một CV bình thường
  parsed.data.experience.sort((a, b) => (b.to ?? '9999').localeCompare(a.to ?? '9999') || b.from.localeCompare(a.from));
  parsed.data.education.sort((a, b) => (b.to ?? b.from ?? 0) - (a.to ?? a.from ?? 0));
  return { profile: parsed.data };
}

/** Phần được hiện công khai trên trang giảng viên — không có SĐT, năm sinh, nơi ở. */
function publicPart(profile) {
  if (!profile) return null;
  const { education, experience, skills, certificates, links } = profile;
  return { education, experience, skills, certificates, links };
}

module.exports = { parseProfile, publicPart, MAX };

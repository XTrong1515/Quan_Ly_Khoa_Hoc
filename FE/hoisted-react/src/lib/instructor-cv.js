/*
 * Hồ sơ năng lực (CV có cấu trúc) của đơn đăng ký giảng viên — luật khớp BE services/instructor-profile.js.
 * Lỗi trả về dạng { 'profile.experience.0.company': 'thông báo' } để hiện ngay dưới ô nhập.
 */

export const CV_MAX = { education: 5, experience: 10, skills: 20, certificates: 10 };
export const CV_MAX_MB = 5;

/** Lỗi của file CV người dùng chọn, null = dùng được. Máy chủ kiểm tra lại theo nội dung file. */
export const cvProblem = (file) => {
  if (!/\.pdf$/i.test(file.name)) return 'Chỉ nhận file PDF. Nếu CV là Word, hãy xuất sang PDF trước.';
  if (file.size > CV_MAX_MB * 1024 * 1024) return `File nặng ${(file.size / 1024 / 1024).toFixed(1)} MB, tối đa ${CV_MAX_MB} MB.`;
  return null;
};

export const SKILL_LEVELS = [['basic', 'Cơ bản'], ['good', 'Thành thạo'], ['expert', 'Chuyên sâu']];
export const skillLevelLabel = (v) => SKILL_LEVELS.find(([k]) => k === v)?.[1] ?? v;
export const LINKS = [
  ['github', 'GitHub', 'https://github.com/…'],
  ['linkedin', 'LinkedIn', 'https://linkedin.com/in/…'],
  ['website', 'Website / portfolio', 'https://…'],
  ['video', 'Video giới thiệu hoặc dạy thử', 'https://youtube.com/…'],
];

export const emptyEducation = () => ({ school: '', degree: '', major: '', from: '', to: '' });
export const emptyExperience = () => ({ company: '', position: '', from: '', to: '', current: false, description: '' });
export const emptyCertificate = () => ({ name: '', issuer: '', year: '', url: '' });

export const BIO_MIN = 50;
/** Tháng hiện tại "YYYY-MM" theo giờ Việt Nam, như máy chủ. */
export const THIS_MONTH = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).slice(0, 7);
const THIS_YEAR = Number(THIS_MONTH.slice(0, 4));
const URL_RE = /^https?:\/\/[^\s]+\.[^\s]+$/i;
const PHONE_RE = /^(0|\+84)\d{9,10}$/;

/** Đơn trước (từ API) → state của form: số thành chuỗi để gắn vào ô nhập. */
export function profileToForm(p) {
  const s = (v) => (v === null || v === undefined ? '' : String(v));
  return {
    fullName: p?.fullName ?? '', phone: p?.phone ?? '', birthYear: s(p?.birthYear), location: p?.location ?? '',
    education: (p?.education ?? []).map((e) => ({ ...emptyEducation(), ...e, from: s(e.from), to: s(e.to) })),
    experience: (p?.experience ?? []).map((e) => ({ ...emptyExperience(), ...e, to: e.to ?? '', current: e.to === null })),
    skills: p?.skills ?? [],
    certificates: (p?.certificates ?? []).map((c) => ({ ...emptyCertificate(), ...c, year: s(c.year) })),
    teaching: p?.teaching ?? '',
    links: { github: '', linkedin: '', website: '', video: '', ...(p?.links ?? {}) },
  };
}

/** State của form → body gửi API. */
export function formToProfile(f) {
  const num = (v) => (String(v).trim() ? Number(v) : null);
  const t = (v) => String(v ?? '').trim();
  return {
    fullName: t(f.fullName), phone: t(f.phone).replace(/[\s.-]/g, ''), birthYear: num(f.birthYear), location: t(f.location),
    education: f.education.map((e) => ({ school: t(e.school), degree: t(e.degree), major: t(e.major), from: num(e.from), to: num(e.to) })),
    experience: f.experience.map((e) => ({
      company: t(e.company), position: t(e.position), from: e.from, to: e.current ? null : e.to, // thiếu tháng kết thúc thì để máy chủ báo lỗi, không lặng lẽ thành "đang làm"
      description: t(e.description),
    })),
    skills: f.skills.map((s) => ({ name: t(s.name), level: s.level })),
    certificates: f.certificates.map((c) => ({ name: t(c.name), issuer: t(c.issuer), year: num(c.year), url: t(c.url) })),
    teaching: t(f.teaching),
    links: Object.fromEntries(Object.entries(f.links).map(([k, v]) => [k, t(v)])),
  };
}

const len = (v) => String(v ?? '').trim().length;
const badYear = (v, min = 1950, max = THIS_YEAR + 6) => len(v) > 0 && !(Number.isInteger(Number(v)) && Number(v) >= min && Number(v) <= max);

/**
 * Tích / bỏ "Đang làm ở đây" cho công việc i. Chỉ MỘT công việc được là hiện tại: tích công việc mới thì công việc cũ
 * tự bỏ tích và cần tháng kết thúc. Trả { experience, ended } — ended: vị trí công việc vừa bị bỏ tích, -1 nếu không có.
 */
export function setCurrentJob(experience, i, current) {
  const ended = current ? experience.findIndex((x, idx) => idx !== i && x.current) : -1;
  return {
    ended,
    experience: experience.map((x, idx) => {
      if (idx === i) return { ...x, current, to: current ? '' : x.to };
      return current && x.current ? { ...x, current: false, to: '' } : x;
    }),
  };
}

const jobKey = (x) => [x.company, x.position, x.from].map((v) => String(v ?? '').trim().toLowerCase()).join('|');

/** Lỗi theo từng bước của form. step: 'personal' | 'background' | 'skills' | 'about' */
export function validateStep(step, form) {
  const e = {};
  const p = form.profile;
  if (step === 'personal') {
    if (len(p.fullName) < 2) e['profile.fullName'] = 'Nhập họ và tên';
    if (!PHONE_RE.test(String(p.phone).replace(/[\s.-]/g, ''))) e['profile.phone'] = 'Số điện thoại chưa đúng, ví dụ 0912345678';
    if (badYear(p.birthYear, 1940, THIS_YEAR - 15)) e['profile.birthYear'] = 'Năm sinh chưa đúng';
    if (len(form.headline) < 10) e.headline = 'Viết ít nhất 10 ký tự, ví dụ vị trí và số năm kinh nghiệm';
    if (len(form.expertise) < 3) e.expertise = 'Ghi ít nhất một chủ đề bạn dạy được';
  }
  if (step === 'background') {
    if (!p.experience.length && !p.education.length) e['profile.background'] = 'Thêm ít nhất 1 mục kinh nghiệm làm việc hoặc học vấn';
    p.experience.forEach((x, i) => {
      const k = `profile.experience.${i}`;
      if (len(x.company) < 2) e[`${k}.company`] = 'Nhập tên công ty / tổ chức';
      if (len(x.position) < 2) e[`${k}.position`] = 'Nhập vị trí';
      if (!x.from) e[`${k}.from`] = 'Chọn tháng bắt đầu';
      else if (x.from > THIS_MONTH) e[`${k}.from`] = 'Tháng bắt đầu đang ở tương lai';
      // Đơn cũ hoặc bản nháp lưu từ trước có thể đang tích nhiều công việc
      if (x.current && p.experience.findIndex((o) => o.current) !== i) e[`${k}.to`] = 'Chỉ chọn "Đang làm ở đây" cho một công việc';
      else if (!x.current && !x.to) e[`${k}.to`] = 'Chọn tháng kết thúc hoặc tích "Đang làm ở đây"';
      else if (!x.current && x.to > THIS_MONTH) e[`${k}.to`] = 'Tháng kết thúc đang ở tương lai. Nếu còn làm, tích "Đang làm ở đây"';
      else if (!x.current && x.from && x.to < x.from) e[`${k}.to`] = 'Tháng kết thúc phải sau tháng bắt đầu';
      const same = p.experience.findIndex((o) => jobKey(o) === jobKey(x));
      if (same < i && len(x.company)) e[`${k}.company`] = `Trùng với công việc ${same + 1}`;
    });
    p.education.forEach((x, i) => {
      const k = `profile.education.${i}`;
      if (len(x.school) < 2) e[`${k}.school`] = 'Nhập tên trường';
      if (badYear(x.from, 1950, THIS_YEAR)) e[`${k}.from`] = 'Năm chưa đúng';
      if (badYear(x.to)) e[`${k}.to`] = 'Năm chưa đúng';
      else if (len(x.from) && len(x.to) && Number(x.to) < Number(x.from)) e[`${k}.to`] = 'Năm kết thúc phải sau năm bắt đầu';
    });
  }
  if (step === 'skills') {
    if (!p.skills.length) e['profile.skills'] = 'Thêm ít nhất 1 kỹ năng';
    p.certificates.forEach((c, i) => {
      const k = `profile.certificates.${i}`;
      if (len(c.name) < 2) e[`${k}.name`] = 'Nhập tên chứng chỉ';
      if (badYear(c.year, 1950, THIS_YEAR)) e[`${k}.year`] = 'Năm chưa đúng';
      if (len(c.url) && !URL_RE.test(c.url.trim())) e[`${k}.url`] = 'Link cần bắt đầu bằng http:// hoặc https://';
    });
  }
  if (step === 'about') {
    if (len(form.bio) < BIO_MIN) e.bio = `Viết ít nhất ${BIO_MIN} ký tự (đang có ${len(form.bio)})`;
    for (const [key] of LINKS) {
      const v = p.links[key];
      if (len(v) && !URL_RE.test(v.trim())) e[`profile.links.${key}`] = 'Link cần bắt đầu bằng http:// hoặc https://';
    }
  }
  return e;
}

/** "2021-04" → "04/2021" */
export const formatMonth = (m) => (m ? `${m.slice(5, 7)}/${m.slice(0, 4)}` : '');

/** Thời gian làm việc, tính cả tháng đầu và tháng cuối: "2021-04" → "2023-01" = "1 năm 10 tháng". to = null: tới nay. */
export function formatDuration(from, to) {
  const index = (m) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7));
  const now = new Date();
  const months = Math.max(1, (to ? index(to) : now.getFullYear() * 12 + now.getMonth() + 1) - index(from) + 1);
  return [Math.floor(months / 12) && `${Math.floor(months / 12)} năm`, months % 12 && `${months % 12} tháng`].filter(Boolean).join(' ');
}
export const period = (from, to) => `${from || '?'} – ${to ?? 'nay'}`;

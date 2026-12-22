const nodemailer = require('nodemailer');

const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.MAIL_FROM,
    pass: process.env.GMAIL_APP_PASSWORD,
  },
});

async function sendResetOtpEmail(toEmail, code, minutes) {
  await transporter.sendMail({
    from: `"LearningJS" <${process.env.MAIL_FROM}>`,
    to: toEmail,
    subject: `${code} là mã đặt lại mật khẩu LearningJS`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:32px;color:#16181D;border:1px solid #E2E4E9;border-radius:12px">
        <h2 style="margin:0 0 20px;font-size:18px">LearningJS</h2>
        <p style="margin:0 0 20px;line-height:1.6">Nhập mã này để đặt lại mật khẩu của bạn:</p>
        <p style="margin:0 0 20px;padding:16px;background:#F1F3F7;border-radius:8px;text-align:center;font-family:monospace;font-size:32px;font-weight:700;letter-spacing:8px">${code}</p>
        <p style="margin:0;color:#5B6170;font-size:14px;line-height:1.6">
          Mã có hiệu lực trong ${minutes} phút. Không đưa mã này cho bất kỳ ai, kể cả người tự nhận là LearningJS.
          Nếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.
        </p>
      </div>
    `,
    text: `Mã đặt lại mật khẩu LearningJS: ${code}\n\nMã có hiệu lực trong ${minutes} phút. Không đưa mã này cho bất kỳ ai.\nNếu bạn không yêu cầu đặt lại mật khẩu, hãy bỏ qua email này.`,
  });
}

module.exports = { sendResetOtpEmail };

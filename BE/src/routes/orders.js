const express = require('express');
const { numericParams } = require('../middleware/numeric-params');
const router = numericParams(express.Router());
const { authMiddleware } = require('../middleware/auth');
const {
  createOrder, verifyPayment, vnpayIpn, zalopayCallback, payOrder, checkMyOrder,
  myOrders, getOrder,
  myTransactions,
} = require('../controllers/orderController');
const { createRequest, withdrawRequest } = require('../controllers/cancelRequestController');

// VNPay gọi server-to-server, không có JWT — phải đứng trước authMiddleware; xác thực bằng chữ ký HMAC
router.get('/vnpay-ipn', vnpayIpn);
// ZaloPay cũng gọi server-to-server (POST JSON { data, mac, type }) — xác thực bằng HMAC key2
// Tài liệu ghi body JSON; nhận thêm form-urlencoded phòng khi cổng gửi kiểu form (body rỗng → mac sai)
router.post('/zalopay-callback', express.urlencoded({ extended: false }), zalopayCallback);

router.use(authMiddleware);

router.get('/me',         myOrders);
router.post('/',          createOrder);
router.post('/verify',    verifyPayment);
router.get('/:id',        getOrder);
router.post('/:id/pay',   payOrder);
router.post('/:id/check', checkMyOrder);
// Học viên không tự hủy đơn: gửi yêu cầu, admin duyệt
router.post('/:id/cancel-request',   createRequest);
router.delete('/:id/cancel-request', withdrawRequest);

module.exports = router;

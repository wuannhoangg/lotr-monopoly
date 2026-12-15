// Vietnamese user-facing texts for network errors and notices. Keep them short; the UI shows them as is.
export const NET_TEXT = {
  noTransport: "Không kết nối được tới mạng. Kiểm tra kết nối và thử lại.",
  noRoom: (code: string) => `Không tìm thấy phòng ${code}. Kiểm tra mã hoặc thử lại.`,
  invalidCode: "Mã phòng không hợp lệ.",
  joinTimeout: (code: string) => `Không vào được phòng ${code}. Mạng chậm hoặc chủ phòng đang offline. Thử lại.`,
  forbiddenChars: (chars: string[]) => `Mã không có ký tự ${chars.join(", ")}, thử ký tự khác.`,
  full: "Phòng đã đủ người.",
  started: "Ván đã bắt đầu, không thể vào phòng.",
  version: "Phiên bản game khác với chủ phòng. Tải lại trang rồi thử lại.",
  closed: "Phòng đã đóng.",
  hostLeft: "Chủ phòng đã rời. Phòng đã đóng.",
  hostLost: "Mất kết nối với chủ phòng. Đang chờ chủ phòng quay lại…",
  resumeFailed: (code: string) => `Không khôi phục được phòng ${code}. Mã đã được máy chủ giữ hoặc dữ liệu phòng bị hỏng. Phòng đã đóng, hãy tạo phòng mới.`,
  hostSilent: "Không nhận được tín hiệu từ chủ phòng. Phòng đã đóng.",
  kicked: "Bạn đã bị chủ phòng đuổi khỏi phòng.",
  badName: "Tên không hợp lệ.",
  raceTaken: "Chủng tộc này đã có người chọn.",
  notYourTurn: "Chưa đến lượt bạn.",
  illegal: "Hành động này không hợp lệ lúc này.",
  notHost: "Chỉ chủ phòng làm được việc này.",
  needTwoPlayers: "Cần ít nhất 2 người chơi.",
  notAllReady: "Còn người chơi chưa sẵn sàng.",
  seatBusy: "Ghế này đang có người.",
  badAction: "Hành động gửi đi bị lỗi.",
  peerLeft: (name: string) => `${name} đã rời phòng.`,
  peerLost: (name: string) => `${name} mất kết nối. Giữ ghế 30 giây.`,
  peerAi: (name: string) => `${name} đã rời, AI tiếp quản.`,
  peerBack: (name: string) => `${name} đã kết nối lại.`,
  directFailed: "Không thiết lập được kết nối trực tiếp. Thử mạng khác.",
  timeout: "Chủ phòng không phản hồi. Thử lại sau.",
  // --- chat ---
  chatSystem: "Hệ thống",
  chatTooLong: "Tin nhắn quá dài (tối đa 300 ký tự).",
  chatRateLimited: "Bạn nhắn quá nhanh",
  hostBack: "Chủ phòng đã quay lại.",
} as const;

/** Maps a host reject reason (protocol.ts RejectReason) to a Vietnamese message. */
export function rejectText(reason: string): string {
  switch (reason) {
    case "full":
      return NET_TEXT.full;
    case "started":
      return NET_TEXT.started;
    case "version":
      return NET_TEXT.version;
    case "closed":
      return NET_TEXT.closed;
    case "badName":
      return NET_TEXT.badName;
    case "raceTaken":
      return NET_TEXT.raceTaken;
    default:
      return NET_TEXT.illegal;
  }
}

/** Maps an actionAck error code (protocol.ts ActionError) to a Vietnamese message. */
export function actionErrorText(code: string | undefined): string {
  switch (code) {
    case "notYourTurn":
      return NET_TEXT.notYourTurn;
    case "notHost":
      return NET_TEXT.notHost;
    case "badAction":
      return NET_TEXT.badAction;
    case "rateLimited":
      return "Bạn thao tác quá nhanh, thử lại sau một chút.";
    default:
      return NET_TEXT.illegal;
  }
}

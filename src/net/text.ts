// Vietnamese user-facing texts for network errors and notices. Keep them short; the UI shows them as is.
export const NET_TEXT = {
  noTransport: "Không kết nối được tới mạng. Kiểm tra kết nối và thử lại.",
  noRoom: (code: string) => `Không tìm thấy phòng ${code}. Kiểm tra mã hoặc thử lại.`,
  invalidCode: "Mã phòng không hợp lệ.",
  joinTimeout: (code: string) => `Không vào được phòng ${code}. Mạng chậm hoặc chủ phòng đang offline. Thử lại.`,
  /** Guest: the join screen spinner line (join budget is DEFAULT_TIMING.joinTimeoutMs = 20 s) */
  joinProgress: "Đang kết nối… có thể mất vài giây nếu mạng yếu (tối đa 20 giây).",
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
  /** Guest: timeout or ICE failure (no direct WebRTC path to the host). */
  directFailed: "Không thiết lập được kết nối trực tiếp với chủ phòng. Thử đổi sang WiFi, hoặc nhờ chủ phòng gửi lại mã.",
  /** Guest: another tab took the same seat with the saved token (the newest tab wins). */
  replaced: "Ghế này đã được mở ở một tab khác. Tab này đã rời phòng.",
  timeout: "Chủ phòng không phản hồi. Thử lại sau.",
  // --- chat ---
  chatSystem: "Hệ thống",
  chatTooLong: "Tin nhắn quá dài (tối đa 300 ký tự).",
  chatRateLimited: "Bạn nhắn quá nhanh",
  hostBack: "Chủ phòng đã quay lại.",
  // --- app switching (DESIGN-MULTIPLAYER.md 10e) ---
  /** Guest: the host is away; the countdown is the time left of the calm notice */
  hostAwayChip: (sec: number) => `Chủ phòng tạm rời đi, đang chờ… (còn ${sec}s)`,
  /** Guest: the calm notice is over, the room is still kept and retried */
  linkLost: "Mất kết nối, đang nối lại…",
  linkRetry: "Thử lại",
  linkLeave: "Rời phòng",
  linkBack: "Đã kết nối lại.",
  hostBackChip: "Chủ phòng đã quay lại.",
  /** Host: its own signalling link (broker) is down */
  brokerDown: "Đang nối lại với máy chủ tín hiệu…",
  brokerBack: "Đã nối lại với máy chủ tín hiệu.",
  /** Host: a guest said its tab is away (seat kept) */
  guestAway: (name: string) => `${name} đang rời đi, giữ ghế cho bạn ấy.`,
  /** Host: a guest's away notice is over, the seat is still kept */
  guestLost: (name: string) => `${name} mất kết nối, vẫn giữ ghế.`,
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

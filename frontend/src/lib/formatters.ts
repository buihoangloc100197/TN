// Bộ chuyển đổi nhãn thuần Việt đồng bộ cho toàn bộ trạng thái, ngôn ngữ và giai đoạn xử lý

export type BadgeTone = 'emerald' | 'violet' | 'amber' | 'rose' | 'zinc' | 'sky';

// Các ngôn ngữ đích chuẩn hóa của hệ thống (Bao gồm Bắt chữ âm thanh sub Tiếng Việt)
export const SUPPORTED_TARGET_LANGUAGES = [
  { code: 'vi', label: 'Tiếng Việt', nativeHint: 'Tiếng Việt - Phụ đề & Lồng tiếng Việt' },
  { code: 'en-GB', label: 'Tiếng Anh (UK/US)', nativeHint: 'English - United Kingdom / US' },
  { code: 'ko', label: 'Tiếng Hàn (Korea)', nativeHint: '한국어 - Korea' },
  { code: 'ja', label: 'Tiếng Nhật (Japan)', nativeHint: '日本語 - Japan' },
  { code: 'zh', label: 'Tiếng Trung Quốc (China)', nativeHint: '中文 - China' },
] as const;

export interface DubbingVoicePreset {
  id: string;
  label: string;
  lang: string;
  edgeVoice: string;
  pitch: string;
  rateOffset: number;
  gender: 'male' | 'female' | 'auto';
  description: string;
}

export const DUBBING_VOICE_PRESETS: DubbingVoicePreset[] = [
  {
    id: 'AUTO_GENDER_PRO',
    label: 'Tự động Đa giọng Nam & Nữ theo nhân vật - vi-VN',
    lang: 'vi',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    pitch: '+0Hz',
    rateOffset: 18,
    gender: 'auto',
    description: 'Tự động nhận diện cao độ F0 từng câu để đổi giọng Nam Minh & Hoài My',
  },
  {
    id: 'VI_CO_GAI_HOAT_NGON',
    label: 'Cô Gái Hoạt Ngôn - vi-VN',
    lang: 'vi',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    pitch: '+2Hz',
    rateOffset: 20,
    gender: 'female',
    description: 'Giọng nữ trẻ trung, linh hoạt, dứt khoát chuẩn review & lồng tiếng phim',
  },
  {
    id: 'VI_THANH_NIEN_TU_TIN',
    label: 'Thanh Niên Tự Tin - vi-VN',
    lang: 'vi',
    edgeVoice: 'vi-VN-NamMinhNeural',
    pitch: '+0Hz',
    rateOffset: 18,
    gender: 'male',
    description: 'Giọng nam chính trầm ấm, rõ chữ, tự tin cho phim hành động / tu tiên',
  },
  {
    id: 'VI_MAI',
    label: 'Mai - vi-VN',
    lang: 'vi',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    pitch: '+0Hz',
    rateOffset: 16,
    gender: 'female',
    description: 'Giọng nữ tự nhiên, truyền cảm như hội thoại đời thường',
  },
  {
    id: 'VI_NHO_NGOT_NGAO',
    label: 'Nhỏ Ngọt Ngào - vi-VN',
    lang: 'vi',
    edgeVoice: 'vi-VN-HoaiMyNeural',
    pitch: '+5Hz',
    rateOffset: 16,
    gender: 'female',
    description: 'Giọng nữ trong trẻo, ngọt ngào cho nhân vật nữ chính / anime',
  },
  {
    id: 'EN_US_MALE',
    label: 'English - en-US',
    lang: 'en-GB',
    edgeVoice: 'en-GB-RyanNeural',
    pitch: '+0Hz',
    rateOffset: 10,
    gender: 'male',
    description: 'Natural English Male Studio Voice',
  },
  {
    id: 'EN_AMERICAN_FEMALE',
    label: 'American Female - en-US',
    lang: 'en-GB',
    edgeVoice: 'en-GB-SoniaNeural',
    pitch: '+0Hz',
    rateOffset: 10,
    gender: 'female',
    description: 'Clear English Female Studio Voice',
  },
  {
    id: 'KO_SUNHI',
    label: 'Sun-Hi Studio - ko-KR',
    lang: 'ko',
    edgeVoice: 'ko-KR-SunHiNeural',
    pitch: '+0Hz',
    rateOffset: 12,
    gender: 'female',
    description: 'Korean Natural Studio Voice',
  },
  {
    id: 'JA_NANAMI',
    label: 'Nanami Anime - ja-JP',
    lang: 'ja',
    edgeVoice: 'ja-JP-NanamiNeural',
    pitch: '+0Hz',
    rateOffset: 12,
    gender: 'female',
    description: 'Japanese Anime & Drama Voice',
  },
  {
    id: 'ZH_XIAOXIAO',
    label: 'Xiaoxiao Drama - zh-CN',
    lang: 'zh',
    edgeVoice: 'zh-CN-XiaoxiaoNeural',
    pitch: '+0Hz',
    rateOffset: 12,
    gender: 'female',
    description: 'Chinese Mandarin Studio Voice',
  },
];

export type DialogueSourceLayer =
  | 'AUTO_DETECT'
  | 'AUDIO_SPEECH_ASR'
  | 'VIDEO_HARDSUB_OCR';

export interface DubbingStudioConfig {
  dialogueSourceLayer: DialogueSourceLayer;
  audioLayer: string;
  voiceId: string;
  addOriginalSubtitle: boolean;
  addDubbedSubtitle: boolean;
  autoCoverOriginalSub: boolean;
}

export const DEFAULT_DUBBING_CONFIG: DubbingStudioConfig = {
  dialogueSourceLayer: 'AUDIO_SPEECH_ASR',
  audioLayer: 'Layer 1',
  voiceId: 'VI_CO_GAI_HOAT_NGON',
  addOriginalSubtitle: false,
  addDubbedSubtitle: true,
  autoCoverOriginalSub: true,
};

export function getBadgeClasses(tone: BadgeTone): string {
  switch (tone) {
    case 'emerald':
      return 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/25';
    case 'violet':
      return 'bg-violet-500/10 text-violet-300 border border-violet-500/25';
    case 'amber':
      return 'bg-amber-500/10 text-amber-300 border border-amber-500/25';
    case 'rose':
      return 'bg-rose-500/10 text-rose-300 border border-rose-500/25';
    case 'sky':
      return 'bg-sky-500/10 text-sky-300 border border-sky-500/25';
    default:
      return 'bg-zinc-500/10 text-zinc-300 border border-zinc-500/25';
  }
}

export function formatVideoStatus(status?: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'CHO_TAI_LEN':
      return { label: 'Chờ tải lên', tone: 'zinc' };
    case 'SAN_SANG_XU_LY':
      return { label: 'Sẵn sàng xử lý', tone: 'sky' };
    case 'DANG_CHO_HANG_DOI':
      return { label: 'Đang xếp hàng', tone: 'amber' };
    case 'DANG_XU_LY':
      return { label: 'Đang xử lý', tone: 'violet' };
    case 'HOAN_TAT':
      return { label: 'Hoàn tất', tone: 'emerald' };
    case 'THAT_BAI':
      return { label: 'Thất bại', tone: 'rose' };
    default:
      return { label: status || 'Chưa xác định', tone: 'zinc' };
  }
}

export function formatPipelineStage(stage?: string): string {
  switch (stage) {
    case 'KIEM_TRA_NGON_NGU_VA_SUB':
      return '1. Nhận diện tiếng & Kiểm tra Sub';
    case 'BOC_TACH_AM_THANH_VA_SUB':
      return '2. Bóc tách Âm thanh & Sub gốc';
    case 'PHIEN_DICH_AM_THANH_VA_SUB':
      return '3. Phiên dịch Âm thanh & Sub';
    case 'GHEP_AM_THANH_VA_SUB':
      return '4. Ghép Âm thanh & Sub vào Video';
    case 'CANH_CHINH_KHOP_GIONG_CHU_NHIP':
      return '5. Canh chỉnh Khớp Giọng, Chữ & Nhịp';
    // Tương thích ngược các bản ghi cũ trong CSDL
    case 'BOC_BANG_WHISPER':
      return 'Nhận diện giọng nói';
    case 'DICH_VAN_BAN':
      return 'Dịch thuật ngữ cảnh';
    case 'NHAN_BAN_GIONG_NOI':
      return 'Nhân bản giọng nói';
    case 'KHOP_KHAU_HINH_LIPSYNC':
      return 'Khớp khẩu hình';
    case 'HOAN_TAT_TOAN_BO':
      return 'Hoàn tất toàn bộ 5 bước';
    default:
      return stage || 'Khởi tạo xử lý';
  }
}

export function formatLanguage(code?: string): string {
  const normalized = (code || '').trim().toLowerCase();
  switch (normalized) {
    case 'vi':
    case 'vi-vn':
      return 'Tiếng Việt';
    case 'en-gb':
    case 'en':
    case 'en-us':
      return 'Tiếng Anh (UK)';
    case 'ko':
    case 'ko-kr':
      return 'Tiếng Hàn (Korea)';
    case 'ja':
    case 'ja-jp':
      return 'Tiếng Nhật (Japan)';
    case 'zh':
    case 'zh-cn':
      return 'Tiếng Trung Quốc (China)';
    case 'auto':
    case '':
      return 'Tự động nhận diện';
    default:
      return code ? code.toUpperCase() : 'Tự động nhận diện';
  }
}

export function formatOriginalSubStatus(
  hasSub?: boolean | number | null,
  subType?: string | null
): { label: string; tone: BadgeTone } {
  const present = Boolean(hasSub);
  if (!present || subType === 'KHONG_CO') {
    return { label: 'Chưa có sub gốc', tone: 'zinc' };
  }
  if (subType === 'PHU_DE_MEM') {
    return { label: 'Đã có sub mềm (Soft-sub)', tone: 'emerald' };
  }
  if (subType === 'PHU_DE_CUNG') {
    return { label: 'Đã có sub trên hình (Hard-sub)', tone: 'amber' };
  }
  return { label: 'Đã có sub gốc', tone: 'sky' };
}

export type AudioOutputMode = 'AUTO' | 'DUB_AND_SUB' | 'SUB_ONLY_KEEP_ORIGINAL';

export function isMusicSyncMode(mode?: string | null): boolean {
  return mode === 'BAI_HAT_AM_NHAC' || mode === 'THUAN_NHAC_NHIP_DIEU';
}

export function formatAudioOutputMode(mode?: string | null): { label: string; tone: BadgeTone } {
  switch (mode) {
    case 'SUB_ONLY_KEEP_ORIGINAL':
      return { label: 'Giữ 100% âm gốc • Sub từng từ', tone: 'amber' };
    case 'DUB_AND_SUB':
      return { label: 'Lồng tiếng AI • Sub khớp giọng', tone: 'emerald' };
    default:
      return { label: 'Mặc định Bật Voice Sub (Lồng tiếng + Xuất kèm Âm gốc)', tone: 'emerald' };
  }
}

export function formatSyncMode(mode?: string | null): { label: string; tone: BadgeTone } {
  switch (mode) {
    case 'BAI_HAT_AM_NHAC':
    case 'THUAN_NHAC_NHIP_DIEU':
      return { label: 'Bài hát • Lồng tiếng theo giai điệu & Xuất kèm Âm gốc', tone: 'emerald' };
    case 'PHIM_DIEN_ANH':
      return { label: 'Phim điện ảnh • Thoại kịch tính & thở/cười', tone: 'rose' };
    case 'VLOG_DOI_SONG':
      return { label: 'Vlog đời sống • Ngữ điệu tự nhiên & âm cảnh', tone: 'emerald' };
    case 'KE_CHUYEN_TRUYEN':
      return { label: 'Kể chuyện / Truyện • Ngữ điệu truyền cảm', tone: 'violet' };
    case 'THOAI_KHAU_HINH':
      return { label: 'Hội thoại • Khớp khẩu hình & sắc thái', tone: 'sky' };
    default:
      return { label: 'Tự động nhận diện thể loại', tone: 'zinc' };
  }
}

export function formatPaymentStatus(status?: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'DA_THANH_TOAN':
      return { label: 'Thành công', tone: 'emerald' };
    case 'DANG_CHO':
      return { label: 'Chờ thanh toán', tone: 'amber' };
    case 'THAT_BAI':
    case 'DA_HUY':
      return { label: 'Đã hủy / Lỗi', tone: 'rose' };
    default:
      return { label: status || 'Đang xử lý', tone: 'zinc' };
  }
}

export function formatQuotaReason(reason?: string): string {
  switch (reason) {
    case 'NAP_TIEN_PAYOS':
      return 'Nạp phút qua VietQR';
    case 'KHAU_TRU_XU_LY_VIDEO':
      return 'Sử dụng xử lý video';
    case 'HOAN_TRA_SU_CO':
      return 'Hoàn phút do sự cố';
    case 'CAP_PHAT_KHOI_TAO':
      return 'Cấp phát khi mở tài khoản';
    case 'QUAN_TRI_DIEU_CHINH':
      return 'Quản trị viên điều chỉnh';
    default:
      return reason || 'Cập nhật hạn mức';
  }
}

export function formatTicketStatus(status?: string): { label: string; tone: BadgeTone } {
  switch (status) {
    case 'MO':
      return { label: 'Mới tiếp nhận', tone: 'sky' };
    case 'DANG_XU_LY':
      return { label: 'Đang hỗ trợ', tone: 'violet' };
    case 'DA_GIAI_QUYET':
      return { label: 'Đã giải quyết', tone: 'emerald' };
    case 'DA_DONG':
      return { label: 'Đã đóng', tone: 'zinc' };
    default:
      return { label: status || 'Mới tiếp nhận', tone: 'zinc' };
  }
}

export function formatTicketPriority(priority?: string): { label: string; tone: BadgeTone } {
  switch (priority) {
    case 'KHAN_CAP':
      return { label: 'Khẩn cấp', tone: 'rose' };
    case 'CAO':
      return { label: 'Cao', tone: 'amber' };
    case 'TRUNG_BINH':
      return { label: 'Trung bình', tone: 'sky' };
    case 'THAP':
      return { label: 'Thấp', tone: 'zinc' };
    default:
      return { label: priority || 'Trung bình', tone: 'zinc' };
  }
}

export function formatTicketCategory(cat?: string): string {
  switch (cat) {
    case 'XU_LY_VIDEO':
      return 'Chất lượng xử lý video';
    case 'THANH_TOAN_HAN_MUC':
      return 'Thanh toán & Hạn mức';
    case 'BAO_MAT_TAI_KHOAN':
      return 'Tài khoản & Bảo mật';
    case 'KHAC':
      return 'Góp ý & Khác';
    default:
      return cat || 'Hỗ trợ chung';
  }
}

export function formatAuditResult(res?: string): { label: string; tone: BadgeTone } {
  if (res === 'THANH_CONG') return { label: 'Thành công', tone: 'emerald' };
  if (res === 'THAT_BAI') return { label: 'Thất bại', tone: 'rose' };
  return { label: res || 'Ghi nhận', tone: 'zinc' };
}

export function getVietnameseGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Chào buổi sáng';
  if (hour < 18) return 'Chào buổi chiều';
  return 'Chào buổi tối';
}

export function formatRoleLabel(role?: string | null): string {
  return role === 'quan_tri_vien' ? 'Quản trị viên' : 'Thành viên';
}

export function maskEmail(email?: string | null): string {
  const raw = (email || '').trim();
  if (!raw || !raw.includes('@')) return 'Đã ẩn thông tin';
  const [local, domain] = raw.split('@');
  if (!domain) return 'Đã ẩn thông tin';
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

export function maskIp(ip?: string | null): string {
  const raw = (ip || '').trim().replace(/^::ffff:/, '');
  if (!raw) return 'Đã ẩn';
  if (raw === '::1' || raw === '127.0.0.1') return 'Thiết bị nội bộ';
  const ipv4Parts = raw.split('.');
  if (ipv4Parts.length === 4) {
    return `${ipv4Parts[0]}.${ipv4Parts[1]}.•••.•••`;
  }
  if (raw.includes(':')) {
    const segments = raw.split(':').filter(Boolean);
    return segments.length >= 2 ? `${segments[0]}:••••` : 'Đã ẩn';
  }
  return 'Đã ẩn';
}

export function summarizeDevice(ua?: string | null): string {
  const raw = (ua || '').trim();
  if (!raw) return 'Trình duyệt web hiện tại';
  if (raw.length < 40 && !raw.includes('Mozilla/')) return raw;

  let browser = 'Trình duyệt';
  if (raw.includes('Edg/')) browser = 'Microsoft Edge';
  else if (raw.includes('OPR/') || raw.includes('Opera')) browser = 'Opera';
  else if (raw.includes('Chrome/') || raw.includes('CriOS/')) browser = 'Google Chrome';
  else if (raw.includes('Firefox/')) browser = 'Firefox';
  else if (raw.includes('Safari/') && !raw.includes('Chrome/')) browser = 'Safari';

  let os = '';
  if (raw.includes('Windows')) os = 'Windows';
  else if (raw.includes('iPhone') || raw.includes('iPad')) os = 'iOS';
  else if (raw.includes('Mac OS X')) os = 'macOS';
  else if (raw.includes('Android')) os = 'Android';
  else if (raw.includes('Linux')) os = 'Linux';

  return os ? `${browser} • ${os}` : browser;
}

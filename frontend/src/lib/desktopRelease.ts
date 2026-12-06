export const DESKTOP_RELEASE = {
  appName: 'ZOREN Studio',
  version: '2.8.3',
  platform: 'Windows',
  installerName: 'ZOREN-Studio-Setup.exe',
  downloadUrl:
    process.env.NEXT_PUBLIC_DESKTOP_DOWNLOAD_URL ||
    'https://github.com/buihoangloc100197/TN/releases/latest/download/ZOREN-Studio-Setup.exe',
  releasesPageUrl: 'https://github.com/buihoangloc100197/TN/releases',
  highlights: [
    'Miễn phí tải xuống & cài đặt nhanh',
    'Tự động tách nhạc nền, dịch và lồng tiếng',
    'Xuất video sắc nét kèm phụ đề chuẩn xác',
    'Đồng bộ dự án và tài khoản an toàn',
  ],
} as const;

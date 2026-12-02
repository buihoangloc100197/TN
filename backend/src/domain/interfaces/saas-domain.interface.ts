export interface AuthenticatedUserContext {
  ma_nguoi_dung: string;
  ten_dang_nhap?: string;
  vai_tro: 'khach_hang' | 'quan_tri_vien';
  sessionToken: string;
}

export interface TokenUsageSnapshot {
  promptTokens: number;
  outputTokens: number;
  thoughtTokens?: number;
  totalTokens: number;
  apiCalls: number;
  models?: string[];
}

export interface PipelineProgressPayload {
  videoId: string;
  status: string;
  currentStage: string;
  stageNumber: number;
  totalStages: number;
  progressPercent: number;
  message: string;
  doneCount?: number;
  totalCount?: number;
  unitLabel?: string;
  queuePosition?: number;
  queueLength?: number;
  tokenUsage?: TokenUsageSnapshot;
  timestamp?: string;
  detectedSourceLang?: string;
  hasOriginalSub?: boolean;
  originalSubType?: string;
  syncMode?: string;
  audioMode?: string;
  extractedVocalStreamUrl?: string | null;
  extractedBgmStreamUrl?: string | null;
  dubbedVoiceStreamUrl?: string | null;
  outputVideoStreamUrl?: string | null;
  originalAudioOutputStreamUrl?: string | null;
  voiceSubOutputStreamUrl?: string | null;
  segments?: Array<{
    index: number;
    start: number;
    end: number;
    sourceText: string;
    translatedText?: string;
  }>;
}

export interface PaymentRealtimePayload {
  orderCode: number;
  checkoutToken?: string;
  userId: string;
  status: 'PAID' | 'CANCELLED' | 'EXPIRED';
  quotaAdded: number;
  newRemainingMinutes?: number;
  message: string;
  redirectUrl: string;
}

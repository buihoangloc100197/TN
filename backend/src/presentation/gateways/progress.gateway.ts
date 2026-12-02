import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import {
  PipelineProgressPayload,
  PaymentRealtimePayload,
} from '../../domain/interfaces/saas-domain.interface';

function resolveSocketCorsOrigins(): string[] {
  const isProd = (process.env.NODE_ENV || '').toLowerCase() === 'production';
  const configured = (process.env.FRONTEND_ORIGIN || '')
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const allowed = isProd
    ? configured
    : Array.from(new Set([...configured, 'http://localhost:3000', 'http://127.0.0.1:3000']));
  return allowed.length > 0 ? allowed : ['http://localhost:3000'];
}

@WebSocketGateway({
  cors: {
    origin: resolveSocketCorsOrigins(),
    credentials: true,
  },
})
export class ProgressGateway {
  @WebSocketServer()
  server!: Server;

  @SubscribeMessage('joinVideoRoom')
  handleJoinRoom(
    @MessageBody() data: { videoId: string },
    @ConnectedSocket() client: Socket
  ) {
    if (
      data?.videoId &&
      typeof data.videoId === 'string' &&
      /^[a-zA-Z0-9_-]{4,80}$/.test(data.videoId)
    ) {
      client.join(`video:${data.videoId}`);
    }
  }

  @SubscribeMessage('joinPaymentRoom')
  handleJoinPaymentRoom(
    @MessageBody() data: { checkoutToken?: string },
    @ConnectedSocket() client: Socket
  ) {
    if (
      data?.checkoutToken &&
      typeof data.checkoutToken === 'string' &&
      /^[a-zA-Z0-9_-]{6,128}$/.test(data.checkoutToken)
    ) {
      client.join(`payment_token:${data.checkoutToken}`);
    }
  }

  broadcastProgress(payload: PipelineProgressPayload) {
    if (!this.server) return;
    this.server.to(`video:${payload.videoId}`).emit('PIPELINE_PROGRESS_UPDATE', payload);
    this.server.emit('PIPELINE_PROGRESS_UPDATE', payload);
  }

  broadcastPaymentUpdate(payload: PaymentRealtimePayload) {
    if (!this.server) return;
    if (payload.checkoutToken) {
      this.server
        .to(`payment_token:${payload.checkoutToken}`)
        .emit('PAYMENT_STATUS_UPDATE', payload);
    }
  }
}

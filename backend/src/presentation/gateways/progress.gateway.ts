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

@WebSocketGateway({
  cors: {
    origin: '*',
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
    if (data?.videoId) {
      client.join(`video:${data.videoId}`);
    }
  }

  @SubscribeMessage('joinPaymentRoom')
  handleJoinPaymentRoom(
    @MessageBody() data: { checkoutToken?: string },
    @ConnectedSocket() client: Socket
  ) {
    if (data?.checkoutToken && typeof data.checkoutToken === 'string') {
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
